from dataclasses import dataclass
from typing import Protocol


@dataclass
class LLMResult:
    text: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    model: str = ""


class LLMError(Exception):
    pass


class LLMProvider(Protocol):
    model: str

    async def complete(
        self, system: str, messages: list[dict], *, json_mode: bool = True, temperature: float = 0.0,
        max_tokens: int = 4096,
    ) -> LLMResult: ...
