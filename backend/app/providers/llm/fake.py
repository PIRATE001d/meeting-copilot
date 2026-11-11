"""Deterministic LLM stand-in for tests: returns queued responses (or the output of a callable)."""

from collections.abc import Callable

from app.providers.llm.base import LLMResult


class FakeLLM:
    model = "fake/model"

    def __init__(self, responses: list[str | Callable[[str, list[dict]], str]] | None = None):
        self.responses = list(responses or [])
        self.calls: list[tuple[str, list[dict]]] = []

    async def complete(self, system, messages, *, json_mode=True, temperature=0.0, max_tokens=4096):
        self.calls.append((system, messages))
        if not self.responses:
            raise AssertionError("FakeLLM ran out of responses")
        r = self.responses.pop(0)
        text = r(system, messages) if callable(r) else r
        return LLMResult(text=text, prompt_tokens=100, completion_tokens=50, model=self.model)
