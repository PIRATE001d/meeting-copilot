"""Batch speech-to-text with AssemblyAI's pre-recorded API, via plain httpx.

Upload the WAV (`POST /v2/upload`), create a transcript, poll until it completes. With
`ASSEMBLYAI_DIARIZE=true` utterances carry a speaker (A, B, ... → 0, 1, ...), which the pipeline
uses instead of pyannote. Without a language hint the language is detected automatically.
"""

import logging
import time
from pathlib import Path

import httpx
import numpy as np

from app.core.config import get_settings
from app.providers.stt.base import SttSegment, Word, whisper_language

log = logging.getLogger(__name__)

BASE_URL = "https://api.assemblyai.com/v2"
POLL_S = 3.0
SENTENCE_END = (".", "?", "!", "؟", "…")
MAX_SEG_S = 20.0
MAX_GAP_S = 1.0


class AssemblyAISTT:
    name = "assemblyai"

    def __init__(self, api_key: str | None = None, models: str | None = None, diarize: bool | None = None,
                 timeout_s: float = 1800.0):
        s = get_settings()
        self.api_key = api_key or s.assemblyai_api_key
        if not self.api_key:
            raise ValueError("ASSEMBLYAI_API_KEY is not set")
        self.models = [m.strip() for m in (models or s.assemblyai_models or "").split(",") if m.strip()]
        self.diarize = s.assemblyai_diarize if diarize is None else diarize
        self.timeout_s = timeout_s

    def request_body(self, audio_url: str, language: str | None) -> dict:
        body: dict = {"audio_url": audio_url, "punctuate": True, "format_text": True,
                      "speaker_labels": self.diarize}
        lang = whisper_language(language) if language and language != "multi" else None
        if lang:
            body["language_code"] = lang
        else:
            body["language_detection"] = True
        if self.models:  # unset = AssemblyAI's default model list
            body["speech_models"] = self.models
        return body

    def transcribe_file(self, path: Path, language=None, on_progress=None, hotwords: str | None = None):
        """Same call shape as FasterWhisperSTT.transcribe_file. Hotwords are ignored."""
        headers = {"Authorization": self.api_key}
        with httpx.Client(timeout=120.0, headers=headers) as client:
            with path.open("rb") as f:
                r = client.post(f"{BASE_URL}/upload", content=f, timeout=self.timeout_s)
            _check(r)
            audio_url = r.json()["upload_url"]
            r = client.post(f"{BASE_URL}/transcript", json=self.request_body(audio_url, language))
            _check(r)
            tid = r.json()["id"]
            deadline = time.monotonic() + self.timeout_s
            while True:
                r = client.get(f"{BASE_URL}/transcript/{tid}")
                _check(r)
                body = r.json()
                if body.get("status") == "completed":
                    break
                if body.get("status") == "error":
                    raise RuntimeError(f"AssemblyAI transcription failed: {body.get('error')}")
                if time.monotonic() > deadline:
                    raise RuntimeError("AssemblyAI transcription timed out")
                time.sleep(POLL_S)
        log.info("AssemblyAI transcript %s: %.1fs audio", tid, body.get("audio_duration") or 0)
        segments = map_response(body)
        if on_progress:
            on_progress(1.0)
        return segments

    def transcribe_array(self, audio: np.ndarray, language=None, hotwords: str | None = None):
        raise NotImplementedError("AssemblyAISTT is batch-only; use the live streaming transcriber")


def _check(r: httpx.Response) -> None:
    if r.status_code >= 400:
        raise RuntimeError(f"AssemblyAI {r.status_code}: {r.text[:500]}")


def _speaker(label) -> int | None:
    """'A' → 0, 'B' → 1, ... (None when the label is missing or not a letter)."""
    if isinstance(label, str) and len(label) == 1 and label.isalpha():
        return ord(label.upper()) - ord("A")
    return None


def _word(w: dict) -> Word:
    # Leading space matches faster-whisper's word text, which audio.align joins with "".
    return Word(start=w["start"] / 1000, end=w["end"] / 1000, text=" " + (w.get("text") or ""),
                probability=float(w.get("confidence") or 1.0), speaker=_speaker(w.get("speaker")))


def _round(x):
    return round(float(x), 3) if x is not None else None


def map_response(body: dict) -> list[SttSegment]:
    """Completed transcript JSON → segments: one per utterance when diarized, otherwise sentence-like
    groups of words (split at sentence ends, pauses over 1 s, or 20 s)."""
    lang = body.get("language_code")
    utterances = body.get("utterances")
    if utterances:
        return [
            SttSegment(start=u["start"] / 1000, end=u["end"] / 1000, text=u["text"].strip(), language=lang,
                       confidence=_round(u.get("confidence")), words=[_word(w) for w in u.get("words") or []],
                       speaker=_speaker(u.get("speaker")))
            for u in utterances if (u.get("text") or "").strip()
        ]
    out: list[SttSegment] = []
    group: list[dict] = []

    def flush():
        if not group:
            return
        conf = [w["confidence"] for w in group if isinstance(w.get("confidence"), int | float)]
        out.append(SttSegment(
            start=group[0]["start"] / 1000, end=group[-1]["end"] / 1000,
            text=" ".join(w["text"] for w in group).strip(), language=lang,
            confidence=_round(sum(conf) / len(conf)) if conf else None, words=[_word(w) for w in group]))
        group.clear()

    for w in body.get("words") or []:
        if group and (w["start"] - group[-1]["end"] > MAX_GAP_S * 1000 or w["end"] - group[0]["start"] > MAX_SEG_S * 1000):
            flush()
        group.append(w)
        if w["text"].rstrip().endswith(SENTENCE_END):
            flush()
    flush()
    return out
