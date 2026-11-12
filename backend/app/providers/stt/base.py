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
    speaker: int | None = None  # set by providers that diarize (Deepgram); None otherwise


@dataclass
class SttSegment:
    start: float
    end: float
    text: str
    language: str | None = None
    confidence: float | None = None
    words: list[Word] = field(default_factory=list)
    # Provider-side speaker number (Deepgram `diarize=true`). When every segment has one, the
    # pipeline uses it instead of running pyannote.
    speaker: int | None = None


def whisper_language(code: str | None) -> str | None:
    """Whisper takes ISO 639-1 codes only: `ar-MA` (Darija, a Deepgram code) becomes `ar`."""
    return code.split("-")[0].lower() if code else None


class SpeechToText(Protocol):
    name: str

    def transcribe_file(
        self, path: Path, language: str | None = None, on_progress=None
    ) -> list[SttSegment]: ...

    def transcribe_array(self, audio: np.ndarray, language: str | None = None) -> list[SttSegment]:
        """16 kHz mono float32 audio. Used for live (rolling-window) transcription."""
        ...
