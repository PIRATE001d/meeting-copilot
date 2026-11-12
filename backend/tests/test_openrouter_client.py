import json

import httpx
import pytest

from app.providers.llm import openrouter
from app.providers.llm.base import LLMError


def _client(monkeypatch, handler, fallbacks=("fb-1", "fb-2")):
    real = httpx.AsyncClient
    monkeypatch.setattr(openrouter.httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(handler), **kw))

    async def no_sleep(_):
        return None

    monkeypatch.setattr(openrouter.asyncio, "sleep", no_sleep)
    llm = openrouter.OpenRouterLLM(model="primary", api_key="test")
    llm.fallbacks = list(fallbacks)
    llm.limiter = openrouter.RateLimiter(10_000)
    llm.reasoning = {"enabled": False}
    return llm


def _ok(model, content, finish="stop"):
    return httpx.Response(200, json={
        "model": model,
        "choices": [{"message": {"content": content}, "finish_reason": finish}],
        "usage": {"prompt_tokens": 10, "completion_tokens": 5,
                  "completion_tokens_details": {"reasoning_tokens": 8000 if not content else 0}},
    })


async def test_empty_completion_moves_to_next_model(monkeypatch):
    sent = []

    def handler(request):
        body = json.loads(request.content)
        sent.append(body)
        if body["model"] == "primary":
            return _ok("primary", "", finish="length")
        return _ok(body["model"], '{"ok": true}')

    llm = _client(monkeypatch, handler)
    res = await llm.complete("sys", [{"role": "user", "content": "hi"}])

    assert res.text == '{"ok": true}'
    assert res.model == "fb-1"
    assert [b["model"] for b in sent] == ["primary", "fb-1"]
    assert sent[0]["models"] == ["primary", "fb-1", "fb-2"]
    assert sent[1]["models"] == ["fb-1", "fb-2"]
    assert sent[0]["reasoning"] == {"enabled": False}


async def test_empty_from_every_model_raises_with_reason(monkeypatch):
    llm = _client(monkeypatch, lambda r: _ok(json.loads(r.content)["model"], "", finish="length"))
    with pytest.raises(LLMError, match="finish_reason=length"):
        await llm.complete("sys", [{"role": "user", "content": "hi"}])


async def test_reasoning_param_dropped_when_rejected(monkeypatch):
    sent = []

    def handler(request):
        body = json.loads(request.content)
        sent.append(body)
        if "reasoning" in body:
            return httpx.Response(400, text='{"error": "unknown parameter: reasoning"}')
        return _ok("primary", '{"ok": true}')

    llm = _client(monkeypatch, handler, fallbacks=())
    res = await llm.complete("sys", [{"role": "user", "content": "hi"}])
    assert res.text == '{"ok": true}'
    assert "reasoning" not in sent[-1] and "models" not in sent[-1]


async def test_mandatory_reasoning_falls_back_to_capped_budget(monkeypatch):
    sent = []

    def handler(request):
        body = json.loads(request.content)
        sent.append(body)
        if body.get("reasoning") == {"enabled": False}:
            return httpx.Response(200, json={"error": {
                "message": "Reasoning is mandatory for this endpoint and cannot be disabled.", "code": 400}})
        return _ok("primary", '{"ok": true}')

    llm = _client(monkeypatch, handler)
    res = await llm.complete("sys", [{"role": "user", "content": "hi"}], max_tokens=8000)
    assert res.text == '{"ok": true}'
    assert sent[-1]["reasoning"] == {"max_tokens": 2000}
    assert sent[-1]["model"] == "primary"  # same model, just a different reasoning setting
    assert len(sent) == 2


async def test_permanent_error_in_body_switches_model(monkeypatch):
    sent = []

    def handler(request):
        body = json.loads(request.content)
        sent.append(body["model"])
        if body["model"] == "primary":
            return httpx.Response(200, json={"error": {"message": "bad request", "code": 400}})
        return _ok(body["model"], '{"ok": true}')

    llm = _client(monkeypatch, handler)
    res = await llm.complete("sys", [{"role": "user", "content": "hi"}])
    assert res.model == "fb-1" and sent == ["primary", "fb-1"]
