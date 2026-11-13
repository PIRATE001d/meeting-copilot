"""Speech-to-text providers. `get_batch_stt()` picks the one the recording pipeline uses."""

import logging

from app.core.config import get_settings

log = logging.getLogger(__name__)

_batch = None


def get_batch_stt():
    """BATCH_STT=deepgram uses Deepgram's pre-recorded API; anything else (default `whisper`), or
    deepgram without DEEPGRAM_API_KEY, uses local faster-whisper."""
    global _batch
    if _batch is None:
        s = get_settings()
        choice = (s.batch_stt or "whisper").strip().lower()
        if choice == "deepgram":
            if s.deepgram_api_key:
                from app.providers.stt.deepgram import DeepgramSTT

                _batch = DeepgramSTT()
            else:
                log.warning("BATCH_STT=deepgram but DEEPGRAM_API_KEY is not set; using faster-whisper")
        elif choice == "assemblyai":
            if s.assemblyai_api_key:
                from app.providers.stt.assemblyai import AssemblyAISTT

                _batch = AssemblyAISTT()
            else:
                log.warning("BATCH_STT=assemblyai but ASSEMBLYAI_API_KEY is not set; using faster-whisper")
        elif choice != "whisper":
            log.warning("Unknown BATCH_STT=%r; using faster-whisper", s.batch_stt)
        if _batch is None:
            from app.providers.stt.faster_whisper import get_stt

            _batch = get_stt()
    return _batch
