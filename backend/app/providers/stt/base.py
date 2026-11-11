from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import numpy as np


@dataclass
class Word:
    start: float  # seconds
    end: float
    text: str
    probability: float = 1.0


@dataclass
class SttSegment:
    start: float
    end: float
    text: str
    language: str | None = None
    confidence: float | None = None
    words: list[Word] = field(default_factory=list)


class SpeechToText(Protocol):
    name: str

    def transcribe_file(
        self, path: Path, language: str | None = None, on_progress=None
    ) -> list[SttSegment]: ...

    def transcribe_array(self, audio: np.ndarray, language: str | None = None) -> list[SttSegment]:
        """16 kHz mono float32 audio. Used for live (rolling-window) transcription."""
        ...
