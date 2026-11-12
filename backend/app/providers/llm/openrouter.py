"""OpenRouter chat-completions client with client-side rate limiting and retry/backoff.
Free models are limited to ~20 requests/minute, so the extractor runs requests sequentially."""

import asyncio
import logging
import time

import httpx

from app.core.config import get_settings
from app.providers.llm.base import LLMError, LLMResult

log = logging.getLogger(__name__)


class RateLimiter:
    def __init__(self, rpm: int):
        self.interval = 60.0 / max(rpm, 1)
        self._next = 0.0
        self._lock = asyncio.Lock()

    async def wait(self):
        async with self._lock:
            now = time.monotonic()
            if self._next > now:
                await asyncio.sleep(self._next - now)
            self._next = max(now, self._next) + self.interval


class OpenRouterLLM:
    def __init__(self, model: str | None = None, api_key: str | None = None):
        s = get_settings()
        self.model = model or s.openrouter_model or ""
        self.api_key = api_key or s.openrouter_api_key
        if not self.api_key or not self.model:
            raise LLMError("OPENROUTER_API_KEY and OPENROUTER_MODEL must be set in .env")
        # OpenRouter tries these in order when the primary model is rate-limited or down.
        self.fallbacks = [m.strip() for m in (s.openrouter_fallback_models or "").split(",") if m.strip() and m.strip() != self.model][:2]
        self.base_url = s.openrouter_base_url
        self.limiter = RateLimiter(s.llm_rpm)
        r = (s.llm_reasoning or "").strip().lower()
        self.reasoning = {"enabled": False} if r == "off" else {"effort": r} if r else None
        self._json_mode_supported = True
        self._reasoning_supported = True

    def _relax_reasoning(self, body: dict, max_tokens: int, why: str) -> None:
        """The endpoint rejected our reasoning setting. If we asked for reasoning off, cap the
        thinking budget instead so the answer still fits in max_tokens; otherwise stop sending it."""
        if body.get("reasoning") == {"enabled": False}:
            self.reasoning = {"max_tokens": max(512, max_tokens // 4)}
            body["reasoning"] = self.reasoning
            log.warning("Reasoning can't be disabled (%s); capping it at %d tokens",
                        why, self.reasoning["max_tokens"])
        else:
            self._reasoning_supported = False
            body.pop("reasoning", None)
            log.warning("Reasoning setting rejected (%s); sending none", why)

    async def complete(self, system, messages, *, json_mode=True, temperature=0.0, max_tokens=4096):
        # OpenRouter only moves to a fallback model when the current one errors. A model that
        # answers 200 with empty content (e.g. a reasoning model that used its whole token budget
        # thinking) never triggers that, so on an empty answer we move down the chain ourselves.
        chain = [self.model, *self.fallbacks]
        idx = 0
        body = {
            "messages": [{"role": "system", "content": system}, *messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode and self._json_mode_supported:
            body["response_format"] = {"type": "json_object"}
        if self.reasoning and self._reasoning_supported:
            body["reasoning"] = self.reasoning

        def set_models():
            body["model"] = chain[idx]
            if len(chain) - idx > 1:
                body["models"] = chain[idx:]
            else:
                body.pop("models", None)

        set_models()
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "X-Title": "Meeting Copilot",
        }
        delay = 5.0
        last_err = ""
        async with httpx.AsyncClient(timeout=httpx.Timeout(180, connect=15)) as client:
            for attempt in range(6):
                await self.limiter.wait()
                try:
                    r = await client.post(f"{self.base_url}/chat/completions", json=body, headers=headers)
                except httpx.HTTPError as e:
                    last_err = f"network error: {e}"
                    await asyncio.sleep(delay)
                    delay = min(delay * 2, 60)
                    continue
                if r.status_code == 400 and "response_format" in body and "response_format" in r.text:
                    # Model does not support JSON mode; fall back to prompt-only JSON.
                    self._json_mode_supported = False
                    body.pop("response_format")
                    continue
                if r.status_code == 400 and "reasoning" in body and "reasoning" in r.text.lower():
                    self._relax_reasoning(body, max_tokens, r.text[:200])
                    continue
                if r.status_code in (429, 500, 502, 503, 504):
                    last_err = f"HTTP {r.status_code}: {r.text[:300]}"
                    retry_after = r.headers.get("retry-after")
                    wait = float(retry_after) if retry_after and retry_after.isdigit() else delay
                    log.warning("OpenRouter %s, retrying in %.0fs", r.status_code, wait)
                    await asyncio.sleep(wait)
                    delay = min(delay * 2, 90)
                    continue
                if r.status_code >= 400:
                    raise LLMError(f"OpenRouter HTTP {r.status_code}: {r.text[:500]}")
                data = r.json()
                served = data.get("model") or body["model"]
                if "error" in data:
                    err = data["error"] if isinstance(data["error"], dict) else {"message": str(data["error"])}
                    last_err = f"{served}: {str(err)[:300]}"
                    if "reasoning" in body and "reasoning" in str(err.get("message", "")).lower():
                        self._relax_reasoning(body, max_tokens, str(err.get("message"))[:200])
                        continue
                    if err.get("code") in (400, 401, 403, 404) and idx + 1 < len(chain):
                        # Not transient: retrying the same model won't help.
                        idx += 1
                        set_models()
                        log.warning("OpenRouter error (%s); switching to %s", last_err, chain[idx])
                        continue
                    if err.get("code") in (400, 401, 403, 404):
                        raise LLMError(f"OpenRouter error: {last_err}")
                    log.warning("OpenRouter returned an error in a 200 response (%s), retrying in %.0fs",
                                last_err, delay)
                    await asyncio.sleep(delay)
                    delay = min(delay * 2, 90)
                    continue
                choice = (data.get("choices") or [{}])[0]
                message = choice.get("message") or {}
                text = message.get("content") or ""
                usage = data.get("usage") or {}
                if not text.strip():
                    finish = choice.get("finish_reason") or choice.get("native_finish_reason")
                    reasoning = ((usage.get("completion_tokens_details") or {}).get("reasoning_tokens")
                                 or len(message.get("reasoning") or ""))
                    last_err = (f"empty completion from {served} (finish_reason={finish}, "
                                f"completion_tokens={usage.get('completion_tokens')}, reasoning={reasoning})")
                    if idx + 1 < len(chain):
                        idx = chain.index(served) + 1 if served in chain[idx:] else idx + 1
                        idx = min(idx, len(chain) - 1)
                        set_models()
                        log.warning("%s; switching to %s", last_err, chain[idx])
                    else:
                        log.warning("%s; retrying in %.0fs", last_err, delay)
                        await asyncio.sleep(delay)
                        delay = min(delay * 2, 90)
                    continue
                if data.get("model") and data["model"] != self.model:
                    log.info("Served by fallback model %s", data["model"])
                return LLMResult(
                    text=text,
                    prompt_tokens=usage.get("prompt_tokens", 0),
                    completion_tokens=usage.get("completion_tokens", 0),
                    model=data.get("model", self.model),
                )
        raise LLMError(f"OpenRouter request failed after retries: {last_err}")


def get_llm() -> OpenRouterLLM:
    return OpenRouterLLM()
