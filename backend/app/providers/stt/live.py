"""Live (streaming) speech-to-text engines behind one interface.

`api/live.py` owns the client WebSocket and the full recording; a `LiveTranscriber` only turns
the audio it is fed into preview events. Events are plain dicts sent to the client as-is:

  {"type": "partial", "start_ms": int, "text": str, "speaker"?: int}
  {"type": "segment", "start_ms": int, "end_ms": int, "text": str, "speaker"?: int, "confidence"?: float}
  {"type": "utterance_end"}
  {"type": "status", "state": str, "message"?: str}

Timestamps are relative to the start of the recording, so they line up with the stored WAV.
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from typing import Protocol

import numpy as np

from app.providers.stt.base import whisper_language

log = logging.getLogger(__name__)

SR = 16000


class LiveTranscriber(Protocol):
    async def start(self) -> None: ...
    async def send_audio(self, pcm: bytes) -> None: ...  # 16 kHz mono s16le
    async def pause(self) -> None: ...
    async def resume(self) -> None: ...
    async def finish(self, flush: bool = True) -> None:
        """Stop the engine. With flush, transcribe what is still pending first. Ends events()."""
        ...
    @property
    def reliable(self) -> bool:
        """Good enough to be the meeting's final transcript (no re-transcription after the call)."""
        ...
    def events(self) -> AsyncIterator[dict]: ...


class _EventQueue:
    """Shared plumbing: an event queue that events() drains until finish() closes it."""

    def __init__(self):
        self._q: asyncio.Queue[dict | None] = asyncio.Queue()

    def emit(self, ev: dict) -> None:
        self._q.put_nowait(ev)

    def close_events(self) -> None:
        self._q.put_nowait(None)

    async def events(self) -> AsyncIterator[dict]:
        while (ev := await self._q.get()) is not None:
            yield ev


class WhisperLiveTranscriber(_EventQueue):
    """Re-runs faster-whisper on a rolling window of uncommitted audio.

    The window is transcribed once it holds MIN_WINDOW_S of audio. Every segment but the last is
    committed; the last may be cut mid-sentence, so it is sent as a partial and re-transcribed with
    the next window, unless the window is final or has grown past FORCE_COMMIT_S.
    """

    MIN_WINDOW_S = 6.0
    FORCE_COMMIT_S = 20.0
    reliable = False  # short windows, no diarization: the batch pass re-transcribes the recording

    def __init__(self, language: str | None, hotwords: str | None, stt=None, offset_samples: int = 0):
        super().__init__()
        self.language = language
        self.hotwords = hotwords
        if stt is None:
            from app.providers.stt.faster_whisper import get_stt
            stt = get_stt()
        self.stt = stt
        self.buf = bytearray()  # audio not yet committed
        self.base = offset_samples  # recording sample index of buf[0]
        self.busy = False
        self._tasks: set[asyncio.Task] = set()

    async def start(self) -> None:
        pass

    async def pause(self) -> None:
        pass

    async def resume(self) -> None:
        pass

    async def send_audio(self, pcm: bytes) -> None:
        self.buf.extend(pcm)
        if not self.busy:
            t = asyncio.create_task(self._maybe_transcribe())
            self._tasks.add(t)
            t.add_done_callback(self._tasks.discard)

    async def finish(self, flush: bool = True) -> None:
        while self.busy:
            await asyncio.sleep(0.1)
        if flush:
            await self._maybe_transcribe(final=True)
        self.close_events()

    def _commit(self, n_samples: int) -> None:
        del self.buf[:n_samples * 2]
        self.base += n_samples

    async def _maybe_transcribe(self, final: bool = False):
        pending = len(self.buf) // 2
        if self.busy or (pending < self.MIN_WINDOW_S * SR and not final) or pending <= SR * 0.3:
            return
        self.busy = True
        try:
            audio = np.frombuffer(bytes(self.buf), dtype=np.int16).astype(np.float32) / 32768.0
            segs = await asyncio.to_thread(self.stt.transcribe_array, audio, self.language, self.hotwords)
            offset_ms = self.base * 1000 // SR
            commit_all = final or pending >= self.FORCE_COMMIT_S * SR
            to_commit = segs if commit_all else segs[:-1]
            for sg in to_commit:
                self.emit({"type": "segment", "start_ms": offset_ms + int(sg.start * 1000),
                           "end_ms": offset_ms + int(sg.end * 1000), "text": sg.text})
            if commit_all:  # with no segments this drops a long silence from the window
                self._commit(len(audio))
            elif segs:
                last = segs[-1]
                self._commit(int(last.start * SR))
                self.emit({"type": "partial", "start_ms": offset_ms + int(last.start * 1000), "text": last.text})
        except Exception as e:
            log.exception("live transcription failed")
            self.emit({"type": "status", "state": "error", "message": str(e)[:300]})
        finally:
            self.busy = False


_warned_no_key = False


def make_live_transcriber(language: str | None, participant_names: list[str]) -> LiveTranscriber:
    """Pick the engine from LIVE_STT. `language` is the meeting's language hint (None = auto)."""
    global _warned_no_key
    from app.core.config import get_settings

    s = get_settings()
    engine = (s.live_stt or "whisper").strip().lower()
    if engine == "deepgram":
        if s.deepgram_api_key:
            from app.providers.stt.deepgram_live import DeepgramLiveTranscriber

            return DeepgramLiveTranscriber(
                s.deepgram_api_key, language or s.deepgram_language, participant_names,
                model=s.deepgram_model, diarize=s.deepgram_diarize, whisper_language=whisper_language(language))
        if not _warned_no_key:
            log.warning("LIVE_STT=deepgram but DEEPGRAM_API_KEY is empty; using whisper for live preview")
            _warned_no_key = True
    elif engine == "assemblyai":
        if s.assemblyai_api_key:
            from app.providers.stt.assemblyai_live import AssemblyAILiveTranscriber

            return AssemblyAILiveTranscriber(
                s.assemblyai_api_key, participant_names, model=s.assemblyai_streaming_model,
                whisper_language=whisper_language(language))
        if not _warned_no_key:
            log.warning("LIVE_STT=assemblyai but ASSEMBLYAI_API_KEY is empty; using whisper for live preview")
            _warned_no_key = True
    elif engine != "whisper":
        log.warning("unknown LIVE_STT=%r; using whisper for live preview", s.live_stt)
    return WhisperLiveTranscriber(whisper_language(language), ", ".join(participant_names) or None)
