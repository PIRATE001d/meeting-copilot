"""Batch speech-to-text with Deepgram's pre-recorded API (`POST /v1/listen`), via plain httpx.

One request per recording: the normalized WAV is uploaded as the body and the response's
`utterances` become `SttSegment`s. With `DEEPGRAM_DIARIZE=true` each utterance carries a Deepgram
speaker number, which the pipeline uses instead of pyannote.
"""

import logging
from collections import Counter
from pathlib import Path

import httpx
import numpy as np

from app.core.config import get_settings
from app.providers.stt.base import SttSegment, Word

log = logging.getLogger(__name__)

LISTEN_URL = "https://api.deepgram.com/v1/listen"


class DeepgramSTT:
    name = "deepgram"

    def __init__(self, api_key: str | None = None, model: str | None = None, language: str | None = None,
                 diarize: bool | None = None, timeout_s: float = 900.0):
        s = get_settings()
        self.api_key = api_key or s.deepgram_api_key
        if not self.api_key:
            raise ValueError("DEEPGRAM_API_KEY is not set")
        self.model = model or s.deepgram_model
        self.language = language or s.deepgram_language
        self.diarize = s.deepgram_diarize if diarize is None else diarize
        self.timeout_s = timeout_s

    def params(self, language: str | None, hotwords: str | None) -> list[tuple[str, str]]:
        """Query params. A meeting's language hint overrides DEEPGRAM_LANGUAGE (default `multi`,
        code-switching). Hotwords (participant names) become one `keyterm` each."""
        p = [
            ("model", self.model),
            ("language", batch_language(language or self.language)),
            ("smart_format", "true"),
            ("punctuate", "true"),
            ("diarize", "true" if self.diarize else "false"),
            ("utterances", "true"),
        ]
        for term in dict.fromkeys(t.strip() for t in (hotwords or "").split(",")):
            if term:
                p.append(("keyterm", term))
        return p

    def transcribe_file(self, path: Path, language=None, on_progress=None, hotwords: str | None = None):
        """Same call shape as FasterWhisperSTT.transcribe_file. Deepgram reports no progress for
        pre-recorded audio, so `on_progress` gets 1.0 once the response is in."""
        params = self.params(language, hotwords)
        content_type = "audio/wav" if path.suffix.lower() == ".wav" else "application/octet-stream"
        with path.open("rb") as f, httpx.Client(timeout=self.timeout_s) as client:
            r = client.post(
                LISTEN_URL, params=params, content=f,
                headers={"Authorization": f"Token {self.api_key}", "Content-Type": content_type},
            )
        if r.status_code >= 400:
            raise RuntimeError(f"Deepgram {r.status_code}: {r.text[:500]}")
        body = r.json()
        log.info("Deepgram request %s: %.1fs audio", body.get("metadata", {}).get("request_id"),
                 body.get("metadata", {}).get("duration") or 0)
        segments = map_response(body, fallback_language=None if (language or self.language) == "multi"
                                else (language or self.language))
        if on_progress:
            on_progress(1.0)
        return segments

    def transcribe_array(self, audio: np.ndarray, language=None, hotwords: str | None = None):
        """Not supported: live transcription goes through Deepgram streaming in `api/live.py`
        (one websocket per session), not one pre-recorded request per rolling window."""
        raise NotImplementedError("DeepgramSTT is batch-only; use the live streaming transcriber")


def map_response(body: dict, fallback_language: str | None = None) -> list[SttSegment]:
    """Deepgram pre-recorded JSON → segments. Uses `results.utterances` (split on pauses and, with
    diarization, on speaker changes). Falls back to one segment per channel transcript when the
    response has no utterances."""
    results = body.get("results") or {}
    channels = results.get("channels") or []
    channel_lang = [
        (ch.get("detected_language") or _first(ch.get("alternatives", [{}])[0].get("languages")))
        for ch in channels
    ]

    out: list[SttSegment] = []
    utterances = results.get("utterances")
    if utterances is not None:
        for u in utterances:
            text = (u.get("transcript") or "").strip()
            if not text:
                continue
            words = [_word(w) for w in u.get("words") or []]
            ch = u.get("channel", 0)
            lang = (_majority([w.get("language") for w in u.get("words") or []])
                    or (channel_lang[ch] if ch < len(channel_lang) else None) or fallback_language)
            out.append(SttSegment(
                start=float(u["start"]), end=float(u["end"]), text=text, language=lang,
                confidence=_round(u.get("confidence")), words=words, speaker=u.get("speaker"),
            ))
        return merge_utterances(out)

    for ch_idx, ch in enumerate(channels):
        alt = (ch.get("alternatives") or [{}])[0]
        raw = alt.get("words") or []
        text = (alt.get("transcript") or "").strip()
        if not text or not raw:
            continue
        speakers = {w.get("speaker") for w in raw}
        out.append(SttSegment(
            start=float(raw[0]["start"]), end=float(raw[-1]["end"]), text=text,
            language=_majority([w.get("language") for w in raw]) or channel_lang[ch_idx] or fallback_language,
            confidence=_round(alt.get("confidence")), words=[_word(w) for w in raw],
            speaker=speakers.pop() if len(speakers) == 1 else None,
        ))
    return out


def batch_language(code: str) -> str:
    """The pre-recorded API with `ar-MA` skipped the first 12.7 s of the Darija sample (no words at
    all), while `ar` transcribed it from 0.0 with the same dialect wording. Streaming `ar-MA` was
    fine, so only batch maps it to `ar`."""
    return "ar" if code.lower() == "ar-ma" else code


SENTENCE_END = (".", "?", "!", "\u061f", "\u2026")  # incl. Arabic question mark and ellipsis
MERGE_GAP_S = 1.0
MERGE_MAX_S = 20.0


def merge_utterances(segs: list[SttSegment]) -> list[SttSegment]:
    """Deepgram splits utterances at every 0.8 s pause, which cut the Darija sample into 2-word
    pieces. Join consecutive pieces from the same speaker across short gaps until a sentence ends,
    so segments read like sentences (raising `utt_split` instead merged whole meetings at 1.6 s)."""
    out: list[SttSegment] = []
    for sg in segs:
        prev = out[-1] if out else None
        if (prev is not None and prev.speaker == sg.speaker and sg.start - prev.end <= MERGE_GAP_S
                and sg.end - prev.start <= MERGE_MAX_S and not prev.text.rstrip().endswith(SENTENCE_END)):
            n_prev, n_new = len(prev.words) or 1, len(sg.words) or 1
            conf = (None if prev.confidence is None or sg.confidence is None
                    else round((prev.confidence * n_prev + sg.confidence * n_new) / (n_prev + n_new), 3))
            out[-1] = SttSegment(
                start=prev.start, end=sg.end, text=f"{prev.text} {sg.text}", language=prev.language or sg.language,
                confidence=conf, words=prev.words + sg.words, speaker=prev.speaker,
            )
        else:
            out.append(sg)
    return out


def _word(w: dict) -> Word:
    # Leading space matches faster-whisper's word text, which audio.align joins with "".
    return Word(
        start=float(w["start"]), end=float(w["end"]),
        text=" " + (w.get("punctuated_word") or w.get("word") or ""),
        probability=float(w.get("confidence", 1.0)), speaker=w.get("speaker"),
    )


def _majority(values):
    vals = [v for v in values if v]
    return Counter(vals).most_common(1)[0][0] if vals else None


def _first(values):
    return values[0] if values else None


def _round(x):
    return round(float(x), 3) if x is not None else None
