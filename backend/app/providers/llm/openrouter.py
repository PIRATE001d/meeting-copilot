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
        self._json_mode_supported = True

    async def complete(self, system, messages, *, json_mode=True, temperature=0.0, max_tokens=4096):
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, *messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if self.fallbacks:
            body["models"] = [self.model, *self.fallbacks]
        if json_mode and self._json_mode_supported:
            body["response_format"] = {"type": "json_object"}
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
                if "error" in data:
                    last_err = str(data["error"])[:300]
                    await asyncio.sleep(delay)
                    delay = min(delay * 2, 90)
                    continue
                choice = (data.get("choices") or [{}])[0]
                text = (choice.get("message") or {}).get("content") or ""
                if not text.strip():
                    last_err = "empty completion"
                    await asyncio.sleep(delay)
                    continue
                usage = data.get("usage") or {}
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
