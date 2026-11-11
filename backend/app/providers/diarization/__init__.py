"""Speaker diarization. Uses pyannote when installed and HF_TOKEN is set; otherwise a no-op
provider that reports a single unknown speaker (we never guess speaker boundaries)."""

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from app.core.config import get_settings

log = logging.getLogger(__name__)


@dataclass
class Turn:
    start: float
    end: float
    label: str


class Diarizer(Protocol):
    name: str
    available: bool

    def diarize(self, wav_path: Path, num_speakers: int | None = None) -> list[Turn]: ...


class NoopDiarizer:
    name = "none"
    available = False

    def diarize(self, wav_path: Path, num_speakers: int | None = None) -> list[Turn]:
        return []


class PyannoteDiarizer:
    name = "pyannote"
    available = True

    def __init__(self, token: str):
        from pyannote.audio import Pipeline  # heavy import

        self.pipeline = Pipeline.from_pretrained("pyannote/speaker-diarization-3.1", use_auth_token=token)
        try:
            import torch

            if torch.backends.mps.is_available():
                self.pipeline.to(torch.device("mps"))
        except Exception:  # pragma: no cover - best effort acceleration
            pass

    def diarize(self, wav_path: Path, num_speakers: int | None = None) -> list[Turn]:
        kwargs = {"num_speakers": num_speakers} if num_speakers else {}
        annotation = self.pipeline(str(wav_path), **kwargs)
        return [Turn(t.start, t.end, label) for t, _, label in annotation.itertracks(yield_label=True)]


_diarizer: Diarizer | None = None


def get_diarizer() -> Diarizer:
    global _diarizer
    if _diarizer is None:
        token = get_settings().hf_token
        if token:
            try:
                _diarizer = PyannoteDiarizer(token)
            except Exception as e:  # not installed, or model terms not accepted
                log.warning("pyannote unavailable (%s); continuing without diarization", e)
                _diarizer = NoopDiarizer()
        else:
            _diarizer = NoopDiarizer()
    return _diarizer
