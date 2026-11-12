"""Local speech-to-text with faster-whisper (CTranslate2). Models download on first use."""

import logging
import math
import threading
import wave
from pathlib import Path

import numpy as np

from app.core.config import BACKEND, get_settings
from app.providers.stt.base import SttSegment, Word

log = logging.getLogger(__name__)


class FasterWhisperSTT:
    name = "faster-whisper"

    def __init__(self, model_size: str | None = None):
        s = get_settings()
        self.model_size = model_size or s.whisper_model
        self.device = s.whisper_device
        self.compute_type = s.whisper_compute_type
        self._model = None
        self._lock = threading.Lock()

    @property
    def model(self):
        with self._lock:
            if self._model is None:
                from faster_whisper import WhisperModel

                log.info("Loading Whisper model %s (%s/%s)", self.model_size, self.device, self.compute_type)
                self._model = WhisperModel(
                    self.model_size, device=self.device, compute_type=self.compute_type,
                    download_root=str(BACKEND / ".models"),
                )
            return self._model

    def _run(self, audio, language, hotwords, word_timestamps, on_progress=None) -> list[SttSegment]:
        segments, info = self.model.transcribe(
            audio,
            language=language,
            multilingual=language is None,  # allows participants to switch languages mid-meeting
            word_timestamps=word_timestamps,
            vad_filter=True,
            # Silero VAD already removes silence. Whisper's own no-speech gate (no_speech_prob > 0.6
            # and avg_logprob < -1) would otherwise drop whole 30 s windows of real speech the model
            # finds hard, e.g. Darija or heavy accents, leaving the transcript cut off mid-meeting.
            no_speech_threshold=None,
            beam_size=5,
            condition_on_previous_text=False,  # reduces hallucination loops on long audio
            hotwords=hotwords,
        )
        out: list[SttSegment] = []
        for seg in segments:
            text = seg.text.strip()
            if not text:
                continue
            out.append(
                SttSegment(
                    start=seg.start, end=seg.end, text=text, language=info.language,
                    confidence=round(math.exp(seg.avg_logprob), 3),
                    words=[Word(w.start, w.end, w.word, w.probability) for w in (seg.words or [])],
                )
            )
            if on_progress and info.duration:
                on_progress(min(seg.end / info.duration, 1.0))
        return out

    def transcribe_file(self, path: Path, language=None, on_progress=None, hotwords: str | None = None):
        """`path` must be a 16 kHz mono 16-bit WAV (the pipeline normalizes with ffmpeg first).
        Loading it ourselves avoids faster-whisper's PyAV decoder."""
        return self._run(load_wav(path), language, hotwords, True, on_progress)

    def transcribe_array(self, audio: np.ndarray, language=None, hotwords: str | None = None):
        return self._run(audio, language, hotwords, False)


def load_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise ValueError("expected 16 kHz mono 16-bit WAV")
        frames = w.readframes(w.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


_stt: FasterWhisperSTT | None = None


def get_stt() -> FasterWhisperSTT:
    global _stt
    if _stt is None:
        _stt = FasterWhisperSTT()
    return _stt
