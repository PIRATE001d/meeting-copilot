"""Live transcription through AssemblyAI's streaming API (wss://streaming.assemblyai.com/v3/ws).

Reuses DeepgramLiveTranscriber's plumbing (backlog replay, one reconnect, whisper fallback); only
the URL, auth header, control messages and message mapping differ. Timestamps in Turn messages are
milliseconds from the start of the connection's audio.

Streaming has no speaker labels, so `reliable` is False: after the call the recording is
re-transcribed by the batch provider (BATCH_STT=assemblyai gives speakers).
"""

import logging
from urllib.parse import urlencode

from app.providers.stt.deepgram_live import DeepgramLiveTranscriber
from app.providers.stt.live import SR

log = logging.getLogger(__name__)

ASSEMBLYAI_URL = "wss://streaming.assemblyai.com/v3/ws"


def build_url(model: str | None) -> str:
    params = [("sample_rate", str(SR)), ("encoding", "pcm_s16le"), ("format_turns", "true")]
    if model:  # unset = AssemblyAI's default streaming model
        params.append(("speech_model", model))
    return f"{ASSEMBLYAI_URL}?{urlencode(params)}"


class AssemblyAIEventMapper:
    """Turn messages → our live events.

    - Turn, end_of_turn=false → partial
    - Turn, end_of_turn=true and formatted → segment + utterance_end
    - Turn, end_of_turn=true but unformatted → partial (the formatted copy follows)

    If a new turn starts while the previous one never produced a formatted final, the last partial
    becomes its segment, so text a viewer saw never vanishes.
    """

    def __init__(self):
        self.offset_ms = 0
        self._open = False
        self._pending: dict | None = None
        self._turn: int | None = None

    def close_utterance(self) -> list[dict]:
        out = [self._pending] if self._pending else []
        self._pending = None
        if not self._open:
            return out
        self._open = False
        return out + [{"type": "utterance_end"}]

    def map(self, msg: dict) -> list[dict]:
        kind = msg.get("type")
        if kind == "Turn":
            return self._turn_msg(msg)
        if kind in ("Error", "error"):
            log.warning("assemblyai error: %s", msg.get("error") or msg.get("message") or msg)
        return []  # Begin, Termination, ...

    def _turn_msg(self, msg: dict) -> list[dict]:
        out: list[dict] = []
        order = msg.get("turn_order")
        if self._turn is not None and order != self._turn:
            out += self.close_utterance()
        self._turn = order
        text = (msg.get("transcript") or "").strip()
        words = [w for w in msg.get("words") or [] if "start" in w and "end" in w]
        if not text:
            return out
        start = self.offset_ms + (int(words[0]["start"]) if words else 0)
        end = self.offset_ms + (int(words[-1]["end"]) if words else 0)
        conf = [w["confidence"] for w in words if isinstance(w.get("confidence"), int | float)]
        seg = {"type": "segment", "start_ms": start, "end_ms": end, "text": text}
        if conf:
            seg["confidence"] = round(sum(conf) / len(conf), 3)
        self._open = True
        if msg.get("end_of_turn") and msg.get("turn_is_formatted"):
            self._pending = None
            out.append(seg)
            self._turn = None
            self._open = False
            return out + [{"type": "utterance_end"}]
        out.append({"type": "partial", "start_ms": start, "text": text})
        self._pending = seg
        return out


class AssemblyAILiveTranscriber(DeepgramLiveTranscriber):
    MSG_FLUSH = "ForceEndpoint"
    MSG_CLOSE = "Terminate"
    MSG_KEEPALIVE = None  # AssemblyAI has no keepalive message

    def __init__(self, api_key: str, keyterms: list[str], *, model: str | None = None,
                 whisper_language: str | None = None, connect=None, whisper_factory=None):
        super().__init__(
            api_key, "", keyterms, whisper_language=whisper_language, connect=connect,
            whisper_factory=whisper_factory, url=build_url(model), headers={"Authorization": api_key},
            mapper=AssemblyAIEventMapper())

    @property
    def reliable(self) -> bool:
        return False
