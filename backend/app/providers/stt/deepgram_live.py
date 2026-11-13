"""Live transcription through Deepgram's streaming API (wss://api.deepgram.com/v1/listen).

Uses the `websockets` package directly (no Deepgram SDK). The audio we receive is exactly the audio
that goes into the stored WAV (paused audio is dropped from both), so Deepgram's timestamps, which
are relative to the audio a connection received, line up with the recording once the connection's
start offset is added.

If the socket drops mid-meeting we reconnect once after a short delay, replaying the audio that
arrived during the gap. If that fails, the rest of the session runs on the local whisper engine and
the client gets a "Live preview degraded" status. When it never degraded, its segments become the
meeting's transcript (see api/live.py); otherwise the batch pipeline re-transcribes the recording.
"""

import asyncio
import contextlib
import json
import logging
import time
from collections import Counter
from urllib.parse import urlencode

from websockets.asyncio.client import connect as ws_connect
from websockets.exceptions import ConnectionClosed

from app.providers.stt.live import SR, WhisperLiveTranscriber, _EventQueue

log = logging.getLogger(__name__)

DEEPGRAM_URL = "wss://api.deepgram.com/v1/listen"
KEEPALIVE_S = 5.0  # Deepgram closes a stream after ~10 s without audio or KeepAlive
RECONNECT_DELAY_S = 1.0
MAX_BACKLOG_S = 60  # audio kept for replay while reconnecting
DRAIN_TIMEOUT_S = 10.0
MAX_KEYTERMS = 50  # Deepgram allows 500 tokens across all keyterms; its guidance is 20-50 terms
DEGRADED = "Live preview degraded"


def build_url(model: str, language: str, diarize: bool, keyterms: list[str]) -> str:
    params = [
        ("model", model), ("language", language),
        ("encoding", "linear16"), ("sample_rate", str(SR)), ("channels", "1"),
        ("interim_results", "true"), ("smart_format", "true"), ("punctuate", "true"),
        ("diarize", "true" if diarize else "false"),
        ("endpointing", "300"), ("utterance_end_ms", "1000"), ("vad_events", "true"),
    ]
    if model.startswith("nova-3"):  # keyterm prompting is Nova-3 only; other models reject it
        seen: set[str] = set()
        for t in keyterms:
            t = " ".join(t.split())
            if t and t.lower() not in seen and len(seen) < MAX_KEYTERMS:
                seen.add(t.lower())
                params.append(("keyterm", t))
    return f"{DEEPGRAM_URL}?{urlencode(params)}"


def _speaker(words: list[dict]) -> int | None:
    spk = [w["speaker"] for w in words if isinstance(w.get("speaker"), int)]
    return Counter(spk).most_common(1)[0][0] if spk else None


def _speaker_runs(words: list[dict]) -> list[list[dict]]:
    runs: list[list[dict]] = []
    for w in words:
        if runs and runs[-1][-1].get("speaker") == w.get("speaker"):
            runs[-1].append(w)
        else:
            runs.append([w])
    return runs


class DeepgramEventMapper:
    """Turns Deepgram streaming messages into our live events.

    - Results, is_final=false → partial (replaces the previous partial)
    - Results, is_final=true → segment(s); split into one segment per speaker run when diarized
    - Results with speech_final=true, or UtteranceEnd → utterance_end (once per utterance)

    Deepgram sometimes never confirms what its interim results showed (common with `multi` on
    Arabic/Darija): the final for that audio comes back empty, or the utterance just ends. The last
    partial then becomes the segment, so text a viewer saw never vanishes from the transcript.
    """

    def __init__(self):
        self.offset_ms = 0  # recording time at which the current connection's audio starts
        self._open = False  # text was emitted since the last utterance_end
        self._pending: dict | None = None  # last partial, as a segment, not yet covered by a final

    def _ms(self, seconds: float) -> int:
        return self.offset_ms + round(seconds * 1000)

    def close_utterance(self) -> list[dict]:
        out = [self._pending] if self._pending else []
        self._pending = None
        if not self._open:
            return out
        self._open = False
        return out + [{"type": "utterance_end"}]

    def map(self, msg: dict) -> list[dict]:
        kind = msg.get("type")
        if kind == "Results":
            return self._results(msg)
        if kind == "UtteranceEnd":
            # last_word_end == -1: the utterance was already finalized (speech_final); ignore
            return [] if msg.get("last_word_end") == -1 else self.close_utterance()
        if kind == "Error":
            log.warning("deepgram error: %s %s", msg.get("variant"), msg.get("description"))
        return []  # Metadata, SpeechStarted, ...

    def _results(self, msg: dict) -> list[dict]:
        alts = (msg.get("channel") or {}).get("alternatives") or [{}]
        alt = alts[0]
        text = (alt.get("transcript") or "").strip()
        words = [w for w in alt.get("words") or [] if "start" in w and "end" in w]
        start = float(msg.get("start") or 0.0)
        out: list[dict] = []
        if not msg.get("is_final"):
            if text:
                ev = {"type": "partial", "start_ms": self._ms(words[0]["start"] if words else start), "text": text}
                if (spk := _speaker(words)) is not None:
                    ev["speaker"] = spk
                out.append(ev)
                self._open = True
                end = words[-1]["end"] if words else start + float(msg.get("duration") or 0.0)
                self._pending = self._segment(words[0]["start"] if words else start, end, text,
                                              _speaker(words), alt.get("confidence"))
            return out
        pending, self._pending = self._pending, None
        if not text and pending:  # the final dropped what the partial showed: keep the partial
            out.append(pending)
            self._open = True
        if text:
            runs = _speaker_runs(words) if words else []
            if len(runs) <= 1:  # one speaker: keep Deepgram's formatted transcript as is
                end = words[-1]["end"] if words else start + float(msg.get("duration") or 0.0)
                out.append(self._segment(words[0]["start"] if words else start, end, text,
                                         _speaker(words), alt.get("confidence")))
            else:
                for run in runs:
                    run_text = " ".join(w.get("punctuated_word") or w.get("word", "") for w in run).strip()
                    conf = [w["confidence"] for w in run if isinstance(w.get("confidence"), int | float)]
                    out.append(self._segment(run[0]["start"], run[-1]["end"], run_text, run[0].get("speaker"),
                                             sum(conf) / len(conf) if conf else None))
            self._open = True
        if msg.get("speech_final"):
            out += self.close_utterance()
        return out

    def _segment(self, start: float, end: float, text: str, speaker, confidence) -> dict:
        ev = {"type": "segment", "start_ms": self._ms(start), "end_ms": self._ms(end), "text": text}
        if isinstance(speaker, int):
            ev["speaker"] = speaker
        if isinstance(confidence, int | float):
            ev["confidence"] = round(float(confidence), 3)
        return ev


async def _default_connect(url: str, headers: dict):
    return await ws_connect(url, additional_headers=headers, open_timeout=5, max_size=None)


class DeepgramLiveTranscriber(_EventQueue):
    # Control messages (JSON `type`) for this vendor's protocol; subclasses for other vendors override.
    MSG_FLUSH: str | None = "Finalize"
    MSG_CLOSE: str | None = "CloseStream"
    MSG_KEEPALIVE: str | None = "KeepAlive"

    def __init__(self, api_key: str, language: str, keyterms: list[str], *, model: str = "nova-3",
                 diarize: bool = True, whisper_language: str | None = None, connect=None, whisper_factory=None,
                 url: str | None = None, headers: dict | None = None, mapper=None):
        super().__init__()
        self.url = url or build_url(model, language, diarize, keyterms)
        self.headers = headers or {"Authorization": f"Token {api_key}"}
        self._connect = connect or _default_connect
        self._whisper_factory = whisper_factory or (
            lambda offset: WhisperLiveTranscriber(whisper_language, ", ".join(keyterms) or None, offset_samples=offset))
        self.mapper = mapper or DeepgramEventMapper()
        self.ws = None  # None while connecting/reconnecting: audio goes to the backlog
        self.received_samples = 0  # audio handed to us so far (recording timeline)
        self.backlog = bytearray()
        self.paused = False
        self.finishing = False
        self.reconnected = False
        self.fallback: WhisperLiveTranscriber | None = None
        self.dropped_audio = False  # the reconnect backlog overflowed: the live text has a gap
        self._last_send = time.monotonic()
        self._recv_task: asyncio.Task | None = None
        self._recover_task: asyncio.Task | None = None
        self._keepalive_task: asyncio.Task | None = None
        self._forward_task: asyncio.Task | None = None

    # --- LiveTranscriber -----------------------------------------------------------------------

    @property
    def reliable(self) -> bool:
        """Deepgram the whole way: once it fell back to whisper (or dropped audio while reconnecting)
        the recording is re-transcribed after the call."""
        return self.fallback is None and not self.dropped_audio

    async def start(self) -> None:
        try:
            await self._open()
        except Exception:
            log.warning("deepgram connect failed, using whisper for live preview", exc_info=True)
            await self._fall_back()
        self._keepalive_task = asyncio.create_task(self._keepalive())

    async def send_audio(self, pcm: bytes) -> None:
        if self.fallback:
            await self.fallback.send_audio(pcm)
            return
        self.received_samples += len(pcm) // 2
        if self.ws is None:
            self._buffer(pcm)
            return
        try:
            await self.ws.send(pcm)
            self._last_send = time.monotonic()
        except ConnectionClosed:
            self._buffer(pcm)  # the receiver notices the close and recovers

    async def pause(self) -> None:
        self.paused = True
        if self.fallback:
            await self.fallback.pause()
        else:
            await self._control(self.MSG_FLUSH)  # flush the pending interim into a final result

    async def resume(self) -> None:
        self.paused = False
        if self.fallback:
            await self.fallback.resume()

    async def finish(self, flush: bool = True) -> None:
        self.finishing = True
        if self._keepalive_task:
            self._keepalive_task.cancel()
        if self._recover_task and not self._recover_task.done():
            try:
                await asyncio.wait_for(self._recover_task, RECONNECT_DELAY_S + 10)
            except (TimeoutError, asyncio.CancelledError):
                pass
        if self.fallback:
            await self.fallback.finish(flush)
            if self._forward_task:
                await self._forward_task
        elif self.ws is not None:
            await self._control(self.MSG_CLOSE)  # Deepgram sends the remaining results, then closes
            if self._recv_task:
                try:
                    await asyncio.wait_for(self._recv_task, DRAIN_TIMEOUT_S if flush else 1.0)
                except (TimeoutError, asyncio.CancelledError):
                    log.warning("deepgram did not close the stream in time")
            with contextlib.suppress(ConnectionClosed, OSError):
                await self.ws.close()
        for ev in self.mapper.close_utterance():
            self.emit(ev)
        self.close_events()

    # --- internals -----------------------------------------------------------------------------

    def _buffer(self, pcm: bytes) -> None:
        self.backlog.extend(pcm)
        excess = len(self.backlog) - MAX_BACKLOG_S * SR * 2
        if excess > 0:  # oldest audio is dropped from the preview (the batch pass still has it)
            del self.backlog[:excess]
            self.dropped_audio = True

    async def _control(self, kind: str | None) -> None:
        if self.ws is None or kind is None:
            return
        try:
            await self.ws.send(json.dumps({"type": kind}))
            self._last_send = time.monotonic()
        except ConnectionClosed:
            pass

    async def _open(self) -> None:
        ws = await self._connect(self.url, self.headers)
        # This connection's audio starts with the backlog (if any), then live frames.
        self.mapper.offset_ms = (self.received_samples - len(self.backlog) // 2) * 1000 // SR
        while self.backlog:
            chunk = bytes(self.backlog)
            self.backlog.clear()
            await ws.send(chunk)
        self.ws = ws  # no await between the last backlog check and this, so no frame is skipped
        self._last_send = time.monotonic()
        self._recv_task = asyncio.create_task(self._receive(ws))

    async def _receive(self, ws) -> None:
        try:
            async for raw in ws:
                if isinstance(raw, bytes):
                    continue
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if isinstance(msg, dict):
                    for ev in self.mapper.map(msg):
                        self.emit(ev)
        except ConnectionClosed as e:
            if not self.finishing:
                log.warning("deepgram stream closed: %s", e)
        except Exception:
            log.exception("deepgram receive failed")
        if self.finishing or self.ws is not ws:
            return
        self.ws = None
        self._recover_task = asyncio.create_task(self._recover())

    async def _recover(self) -> None:
        for ev in self.mapper.close_utterance():
            self.emit(ev)
        if not self.reconnected:
            self.reconnected = True
            await asyncio.sleep(RECONNECT_DELAY_S)
            if self.finishing:
                return
            try:
                await self._open()
                log.info("deepgram stream reconnected")
                return
            except Exception:
                log.warning("deepgram reconnect failed", exc_info=True)
        if not self.finishing:
            await self._fall_back()

    async def _fall_back(self) -> None:
        wl = self._whisper_factory(self.received_samples - len(self.backlog) // 2)
        audio = bytes(self.backlog)
        self.backlog.clear()
        if audio:
            await wl.send_audio(audio)
        self.fallback = wl  # set right after the backlog so later frames follow it in order
        self._forward_task = asyncio.create_task(self._forward(wl))
        self.emit({"type": "status", "state": "paused" if self.paused else "listening", "message": DEGRADED})

    async def _forward(self, wl: WhisperLiveTranscriber) -> None:
        async for ev in wl.events():
            self.emit(ev)

    async def _keepalive(self) -> None:
        while True:
            await asyncio.sleep(min(1.0, KEEPALIVE_S / 2))
            if self.ws is not None and time.monotonic() - self._last_send >= KEEPALIVE_S:
                await self._control(self.MSG_KEEPALIVE)
