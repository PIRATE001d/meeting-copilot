"""Deepgram live engine: message mapping, socket handling, fallback, engine selection.

Everything but the last test runs without the network. The fixture follows the message shapes in
Deepgram's streaming API reference (Results / UtteranceEnd / SpeechStarted / Error / Metadata).
"""

import asyncio
import json
import os
import wave
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest
from websockets.exceptions import ConnectionClosedError

from app.core.config import ROOT, get_settings
from app.providers.stt import deepgram_live as dg
from app.providers.stt import live as live_mod
from app.providers.stt.deepgram_live import DeepgramEventMapper, DeepgramLiveTranscriber, build_url
from app.providers.stt.live import SR, WhisperLiveTranscriber

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "deepgram_live_stream.json").read_text())


def silence(seconds: float) -> bytes:
    return b"\x00\x00" * int(seconds * SR)


# --- mapper ---------------------------------------------------------------------------------------

def test_mapper_on_recorded_stream():
    m = DeepgramEventMapper()
    out = [ev for msg in FIXTURE for ev in m.map(msg)]
    assert out == [
        {"type": "partial", "start_ms": 520, "text": "hello every", "speaker": 0},
        {"type": "segment", "start_ms": 520, "end_ms": 2020, "text": "Hello everyone, let's start.",
         "speaker": 0, "confidence": 0.982},
        # speech_final with two speakers: one segment per speaker run, then the utterance closes
        {"type": "segment", "start_ms": 2200, "end_ms": 2500, "text": "Okay.", "speaker": 0, "confidence": 0.9},
        {"type": "segment", "start_ms": 2900, "end_ms": 3800, "text": "Sounds good to me.", "speaker": 1,
         "confidence": 0.975},
        {"type": "utterance_end"},
        # the UtteranceEnd right after speech_final is a duplicate; empty finals are dropped
        {"type": "segment", "start_ms": 5100, "end_ms": 6300, "text": "Le budget est validé.", "speaker": 1,
         "confidence": 0.9},
        {"type": "utterance_end"},
    ]


def _partial(text: str, start: float, end: float, speaker: int = 0) -> dict:
    return {"type": "Results", "start": start, "duration": end - start, "is_final": False, "speech_final": False,
            "channel": {"alternatives": [{"transcript": text, "confidence": 0.7, "words": [
                {"word": text, "start": start, "end": end, "speaker": speaker}]}]}}


def test_mapper_keeps_partials_the_final_dropped():
    """Deepgram showed text as a partial but its final came back empty: the partial is kept."""
    m = DeepgramEventMapper()
    empty_final = {"type": "Results", "start": 0.0, "duration": 2.0, "is_final": True, "speech_final": True,
                   "channel": {"alternatives": [{"transcript": "", "confidence": 0.0, "words": []}]}}
    m.map(_partial("السلام", 0.2, 0.8))
    assert m.map(empty_final) == [
        {"type": "segment", "start_ms": 200, "end_ms": 800, "text": "السلام", "speaker": 0, "confidence": 0.7},
        {"type": "utterance_end"},
    ]
    # the utterance ends with only a partial: it is kept before the utterance closes
    m.map(_partial("labas", 3.0, 3.5, speaker=1))
    assert m.map({"type": "UtteranceEnd", "last_word_end": 3.5}) == [
        {"type": "segment", "start_ms": 3000, "end_ms": 3500, "text": "labas", "speaker": 1, "confidence": 0.7},
        {"type": "utterance_end"},
    ]
    # a real final replaces the partial: no duplicate
    m.map(_partial("ok", 5.0, 5.2))
    final = {"type": "Results", "start": 5.0, "duration": 1.0, "is_final": True, "speech_final": False,
             "channel": {"alternatives": [{"transcript": "Ok.", "confidence": 0.9, "words": [
                 {"word": "ok", "punctuated_word": "Ok.", "start": 5.0, "end": 5.3, "speaker": 0}]}]}}
    assert [e["text"] for e in m.map(final)] == ["Ok."]
    assert m.map({"type": "UtteranceEnd", "last_word_end": 5.3}) == [{"type": "utterance_end"}]


def test_mapper_offset_and_no_diarization():
    m = DeepgramEventMapper()
    m.offset_ms = 60_000  # second connection, started one minute into the recording
    msg = {"type": "Results", "start": 1.0, "duration": 2.0, "is_final": True, "speech_final": True,
           "channel": {"alternatives": [{"transcript": "No words here.", "confidence": 0.8}]}}
    assert m.map(msg) == [
        {"type": "segment", "start_ms": 61_000, "end_ms": 63_000, "text": "No words here.", "confidence": 0.8},
        {"type": "utterance_end"},
    ]
    assert m.map({"type": "UtteranceEnd", "last_word_end": 3.0}) == []  # nothing open
    assert m.map({"type": "Results", "is_final": False, "channel": {"alternatives": []}}) == []
    assert m.map({"type": "Mystery"}) == []


def test_build_url():
    url = build_url("nova-3", "multi", True, ["Mohamed Bencheikh", "Youssef", "youssef", "  ", "Ahmed  El Amrani"])
    u = urlparse(url)
    assert f"{u.scheme}://{u.netloc}{u.path}" == "wss://api.deepgram.com/v1/listen"
    q = parse_qs(u.query)
    assert q["model"] == ["nova-3"] and q["language"] == ["multi"]
    assert q["encoding"] == ["linear16"] and q["sample_rate"] == ["16000"] and q["channels"] == ["1"]
    for k in ("interim_results", "smart_format", "punctuate", "diarize", "vad_events"):
        assert q[k] == ["true"], k
    assert q["endpointing"] == ["300"] and q["utterance_end_ms"] == ["1000"]
    assert q["keyterm"] == ["Mohamed Bencheikh", "Youssef", "Ahmed El Amrani"]
    q2 = parse_qs(urlparse(build_url("nova-2", "en", False, ["Youssef"])).query)
    assert "keyterm" not in q2 and q2["diarize"] == ["false"]


# --- transcriber with a fake socket ---------------------------------------------------------------

class FakeSocket:
    """Stands in for a websockets ClientConnection. Push messages with feed(); end with end()."""

    def __init__(self, on_close_stream=None):
        self.sent: list = []
        self.inbox: asyncio.Queue = asyncio.Queue()
        self.closed = False
        self.on_close_stream = on_close_stream or []

    def feed(self, msg):
        self.inbox.put_nowait(json.dumps(msg) if isinstance(msg, dict) else msg)

    def end(self, exc: Exception | None = None):
        self.inbox.put_nowait(exc or StopAsyncIteration())

    async def send(self, data):
        if self.closed:
            raise ConnectionClosedError(None, None)
        self.sent.append(data)
        if isinstance(data, str) and json.loads(data)["type"] == "CloseStream":
            for msg in self.on_close_stream:
                self.feed(msg)
            self.end()

    async def close(self):
        self.closed = True

    def __aiter__(self):
        return self

    async def __anext__(self):
        item = await self.inbox.get()
        if isinstance(item, BaseException):
            if isinstance(item, ConnectionClosedError):
                self.closed = True
            raise item
        return item

    def audio_bytes(self) -> int:
        return sum(len(d) for d in self.sent if isinstance(d, bytes))

    def controls(self) -> list[str]:
        return [json.loads(d)["type"] for d in self.sent if isinstance(d, str)]


class Connector:
    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.calls: list[tuple[str, dict]] = []

    async def __call__(self, url, headers):
        self.calls.append((url, headers))
        out = self.outcomes.pop(0)
        if isinstance(out, Exception):
            raise out
        return out


class FakeWhisper(WhisperLiveTranscriber):
    def __init__(self, offset):
        super().__init__(None, None, stt=object(), offset_samples=offset)
        self.offset = offset
        self.audio = bytearray()
        self.finished = None

    async def send_audio(self, pcm):
        self.audio.extend(pcm)

    async def finish(self, flush=True):
        self.finished = flush
        self.emit({"type": "segment", "start_ms": self.offset * 1000 // SR, "end_ms": 0, "text": "whisper"})
        self.close_events()


def make(connector, **kw):
    made = {}

    def wf(offset):
        made["whisper"] = FakeWhisper(offset)
        return made["whisper"]

    tr = DeepgramLiveTranscriber("sekret", "multi", ["Youssef"], connect=connector, whisper_factory=wf, **kw)
    return tr, made


async def drain(tr) -> list[dict]:
    return [ev async for ev in tr.events()]


async def until(cond, timeout=3.0):
    for _ in range(int(timeout / 0.01)):
        if cond():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("condition not met")


async def test_streams_audio_and_drains_on_finish():
    sock = FakeSocket(on_close_stream=[FIXTURE[3], {"type": "Metadata", "duration": 4.0}])
    conn = Connector(sock)
    tr, _ = make(conn)
    await tr.start()
    url, headers = conn.calls[0]
    assert headers == {"Authorization": "Token sekret"} and "keyterm=Youssef" in url
    await tr.send_audio(silence(1))
    sock.feed(FIXTURE[1])
    await tr.pause()
    await tr.resume()
    await tr.send_audio(silence(1))
    await tr.finish(flush=True)
    events = await drain(tr)
    assert sock.audio_bytes() == len(silence(2))
    assert sock.controls() == ["Finalize", "CloseStream"]
    assert [e["type"] for e in events] == ["partial", "segment", "segment", "utterance_end"]
    assert sock.closed
    assert tr.reliable is True  # Deepgram the whole way: its segments become the transcript


async def test_keepalive_while_idle(monkeypatch):
    monkeypatch.setattr(dg, "KEEPALIVE_S", 0.05)
    sock = FakeSocket()
    tr, _ = make(Connector(sock))
    await tr.start()
    await tr.pause()
    await until(lambda: sock.controls().count("KeepAlive") >= 2)
    await tr.finish(flush=False)
    assert await drain(tr) == []


async def test_reconnects_once_and_keeps_timestamps_aligned(monkeypatch):
    monkeypatch.setattr(dg, "RECONNECT_DELAY_S", 0.01)
    first, second = FakeSocket(), FakeSocket(on_close_stream=[{
        "type": "Results", "start": 0.0, "duration": 1.0, "is_final": True, "speech_final": False,
        "channel": {"alternatives": [{"transcript": "after", "confidence": 0.9,
                                      "words": [{"word": "after", "start": 2.5, "end": 3.0, "confidence": 0.9}]}]}}])
    conn = Connector(first, second)
    tr, made = make(conn)
    await tr.start()
    await tr.send_audio(silence(10))
    first.feed(FIXTURE[1])  # a partial is open when the socket drops
    first.end(ConnectionClosedError(None, None))
    await until(lambda: tr.ws is None)
    await tr.send_audio(silence(2))  # arrives during the gap: replayed to the new socket
    await until(lambda: tr.ws is second)
    await tr.send_audio(silence(1))
    await tr.finish(flush=True)
    events = await drain(tr)
    assert second.audio_bytes() == len(silence(3))
    assert tr.mapper.offset_ms == 10_000 and "whisper" not in made
    assert events[-2:] == [
        {"type": "segment", "start_ms": 12_500, "end_ms": 13_000, "text": "after", "confidence": 0.9},
        {"type": "utterance_end"},
    ]
    # the partial open when the socket dropped is kept, then the utterance closes
    assert events[:3] == [{"type": "partial", "start_ms": 520, "text": "hello every", "speaker": 0},
                          {"type": "segment", "start_ms": 520, "end_ms": 1020, "text": "hello every",
                           "speaker": 0, "confidence": 0.91},
                          {"type": "utterance_end"}]


async def test_falls_back_to_whisper_after_failed_reconnect(monkeypatch):
    monkeypatch.setattr(dg, "RECONNECT_DELAY_S", 0.01)
    first = FakeSocket()
    tr, made = make(Connector(first, OSError("unreachable")))
    await tr.start()
    await tr.send_audio(silence(4))
    first.end(ConnectionClosedError(None, None))
    await until(lambda: tr.ws is None)
    await tr.send_audio(silence(1))
    await until(lambda: tr.fallback is not None)
    await tr.send_audio(silence(2))
    await tr.finish(flush=True)
    events = await drain(tr)
    w = made["whisper"]
    assert w.offset == 4 * SR and len(w.audio) == len(silence(3)) and w.finished is True
    assert {"type": "status", "state": "listening", "message": "Live preview degraded"} in events
    assert events[-1] == {"type": "segment", "start_ms": 4000, "end_ms": 0, "text": "whisper"}
    assert tr.reliable is False  # the recording gets re-transcribed after the call


async def test_initial_connect_failure_uses_whisper():
    tr, made = make(Connector(OSError("401")))
    await tr.start()
    await tr.send_audio(silence(1))
    await tr.finish(flush=False)
    events = await drain(tr)
    assert made["whisper"].offset == 0 and made["whisper"].finished is False
    assert events[0]["message"] == "Live preview degraded"


# --- engine selection -----------------------------------------------------------------------------

@pytest.fixture
def settings(monkeypatch):
    s = get_settings()
    for k in ("live_stt", "deepgram_api_key", "deepgram_language"):
        monkeypatch.setattr(s, k, getattr(s, k))
    monkeypatch.setattr(live_mod, "_warned_no_key", False)
    return s


def test_engine_selection(settings, caplog, monkeypatch):
    monkeypatch.setattr("app.providers.stt.faster_whisper.get_stt", lambda: object())
    settings.live_stt, settings.deepgram_api_key = "deepgram", None
    tr = live_mod.make_live_transcriber("fr", ["Mohamed", "Youssef"])
    assert isinstance(tr, WhisperLiveTranscriber) and tr.hotwords == "Mohamed, Youssef" and tr.language == "fr"
    assert "DEEPGRAM_API_KEY is empty" in caplog.text

    settings.deepgram_api_key, settings.deepgram_language = "k", "multi"
    tr = live_mod.make_live_transcriber(None, ["Mohamed"])
    assert isinstance(tr, DeepgramLiveTranscriber) and "language=multi" in tr.url
    tr = live_mod.make_live_transcriber("ar", [])
    assert "language=ar&" in tr.url  # the meeting's language hint wins over DEEPGRAM_LANGUAGE
    tr = live_mod.make_live_transcriber("ar-MA", [])
    assert "language=ar-MA&" in tr.url  # Darija: Deepgram gets the regional code...
    assert tr._whisper_factory(0).language == "ar"  # ...and the whisper fallback the base code

    settings.deepgram_api_key = None
    assert live_mod.make_live_transcriber("ar-MA", []).language == "ar"

    settings.live_stt = "whisper"
    assert isinstance(live_mod.make_live_transcriber(None, []), WhisperLiveTranscriber)


# --- real Deepgram (only with a key) --------------------------------------------------------------

DEEPGRAM_KEY = os.environ.get("DEEPGRAM_API_KEY") or get_settings().deepgram_api_key


@pytest.mark.skipif(not DEEPGRAM_KEY, reason="DEEPGRAM_API_KEY not set")
async def test_deepgram_integration():
    s = get_settings()
    samples = sorted((ROOT / "samples").glob("*.wav"))
    if samples:
        with wave.open(str(samples[0]), "rb") as w:
            assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (SR, 1, 2), "need 16 kHz mono s16 WAV"
            pcm = w.readframes(SR * 20)
    else:
        pcm = silence(3)
    tr = DeepgramLiveTranscriber(DEEPGRAM_KEY, s.deepgram_language, ["Mohamed"], model=s.deepgram_model,
                                 diarize=s.deepgram_diarize)
    await tr.start()
    assert tr.fallback is None, "could not connect to Deepgram"
    chunk = SR * 2 // 10  # 100 ms frames at real-time speed
    for i in range(0, len(pcm), chunk):
        await tr.send_audio(pcm[i:i + chunk])
        await asyncio.sleep(0.1)
    await tr.finish(flush=True)
    events = await drain(tr)
    assert not [e for e in events if e["type"] == "status"], events
    if samples:
        segs = [e for e in events if e["type"] == "segment"]
        assert segs and all(0 <= e["start_ms"] <= e["end_ms"] <= len(pcm) * 1000 // (2 * SR) + 500 for e in segs)
