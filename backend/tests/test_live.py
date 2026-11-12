"""Live transcription engines (no network, no Whisper model)."""

import asyncio
import json
import uuid

import pytest

from app.api import live as live_api
from app.core.deps import ACCESS_COOKIE
from app.providers.stt.base import SttSegment
from app.providers.stt.live import SR, WhisperLiveTranscriber
from app.workers import queue


class FakeStt:
    """Returns canned segments per call and records the window lengths it was given."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.windows: list[float] = []
        self.hotwords = None

    def transcribe_array(self, audio, language=None, hotwords=None):
        self.windows.append(len(audio) / SR)
        self.hotwords = hotwords
        return self.answers.pop(0) if self.answers else []


def silence(seconds: float) -> bytes:
    return b"\x00\x00" * int(seconds * SR)


async def collect(tr) -> list[dict]:
    return [ev async for ev in tr.events()]


async def settle(tr):
    while tr.busy or tr._tasks:
        await asyncio.sleep(0.01)


async def test_whisper_rolling_window_holds_back_last_segment():
    stt = FakeStt(
        [SttSegment(0.0, 2.0, "Hello team."), SttSegment(4.5, 6.5, "Let's start")],
        [SttSegment(0.0, 2.5, "Let's start with the budget.")],
    )
    tr = WhisperLiveTranscriber("en", "Mohamed, Youssef", stt=stt)
    await tr.start()
    await tr.send_audio(silence(3))  # under MIN_WINDOW_S: nothing runs
    await settle(tr)
    assert stt.windows == []
    await tr.send_audio(silence(4))
    await settle(tr)
    assert stt.windows == [7.0] and stt.hotwords == "Mohamed, Youssef"
    # the held-back partial starts the next window
    assert tr.base == int(4.5 * SR)
    await tr.finish(flush=True)
    assert await collect(tr) == [
        {"type": "segment", "start_ms": 0, "end_ms": 2000, "text": "Hello team."},
        {"type": "partial", "start_ms": 4500, "text": "Let's start"},
        {"type": "segment", "start_ms": 4500, "end_ms": 7000, "text": "Let's start with the budget."},
    ]
    assert stt.windows == [7.0, 2.5]


async def test_whisper_force_commit_and_no_flush():
    stt = FakeStt([], [SttSegment(1.0, 2.0, "late")])
    tr = WhisperLiveTranscriber(None, None, stt=stt)
    await tr.send_audio(silence(21))  # long silence past FORCE_COMMIT_S is dropped
    await settle(tr)
    assert tr.base == 21 * SR and len(tr.buf) == 0
    await tr.send_audio(silence(2))
    await tr.finish(flush=False)  # disconnect: no final pass
    assert await collect(tr) == []
    assert stt.windows == [21.0]


async def test_whisper_error_becomes_status():
    class Boom:
        def transcribe_array(self, *a):
            raise RuntimeError("model exploded")

    tr = WhisperLiveTranscriber(None, None, stt=Boom())
    await tr.send_audio(silence(7))
    await settle(tr)
    await tr.finish(flush=False)
    assert await collect(tr) == [{"type": "status", "state": "error", "message": "model exploded"}]


# --- /live endpoint, driven with a fake WebSocket and a fake engine -------------------------------

class FakeWS:
    def __init__(self, token: str, incoming: list[dict], query: dict | None = None):
        self.headers = {"authorization": f"Bearer {token}"}
        self.query_params = query or {}
        self.cookies = {}
        self.incoming = list(incoming)
        self.sent: list[dict] = []
        self.closed = False

    async def accept(self):
        pass

    async def receive(self):
        await asyncio.sleep(0)  # let the pump run between frames
        return self.incoming.pop(0) if self.incoming else {"type": "websocket.disconnect"}

    async def send_text(self, text):
        self.sent.append(json.loads(text))

    async def close(self, code=1000):
        self.closed = True


class EchoTranscriber(WhisperLiveTranscriber):
    """Records calls; emits a segment per audio frame so we can check the pump."""

    def __init__(self):
        super().__init__(None, None, stt=FakeStt())
        self.calls: list[str] = []
        self.received = 0

    async def send_audio(self, pcm):
        self.received += len(pcm)
        self.emit({"type": "segment", "start_ms": 0, "end_ms": 1, "text": f"chunk{self.received}"})

    async def pause(self):
        self.calls.append("pause")

    async def resume(self):
        self.calls.append("resume")

    async def finish(self, flush=True):
        self.calls.append(f"finish:{flush}")
        self.close_events()


class FakeStorage:
    def __init__(self):
        self.keys = []

    async def put_file(self, key, src):
        self.keys.append(key)


@pytest.fixture
def live_env(monkeypatch):
    made = {}

    def factory(language, names):
        made["names"] = names
        made["tr"] = EchoTranscriber()
        return made["tr"]

    storage = FakeStorage()
    jobs = []

    async def fake_enqueue(job, *args):
        jobs.append((job, args))

    monkeypatch.setattr(live_api, "make_live_transcriber", factory)
    monkeypatch.setattr(live_api, "get_storage", lambda: storage)
    old = queue.enqueue
    queue.set_enqueue(fake_enqueue)
    yield made, storage, jobs
    queue.set_enqueue(old)


async def test_live_endpoint_forwards_audio_and_events(client, ws, live_env):
    made, storage, jobs = live_env
    wid = ws["id"]
    mid = (await client.post(f"/api/v1/workspaces/{wid}/meetings", json={
        "title": "Sync", "participants": [{"display_name": "Mohamed"}, {"display_name": "Youssef"}],
    })).json()["id"]
    one_s = silence(1)
    fake = FakeWS(client.cookies[ACCESS_COOKIE], [
        {"type": "websocket.receive", "bytes": one_s},
        {"type": "websocket.receive", "text": '{"type": "pause"}'},
        {"type": "websocket.receive", "bytes": one_s},  # dropped while paused
        {"type": "websocket.receive", "text": '{"type": "resume"}'},
        {"type": "websocket.receive", "bytes": one_s},
        {"type": "websocket.receive", "text": '{"type": "stop"}'},
    ])
    await live_api.live(fake, uuid.UUID(wid), uuid.UUID(mid))

    tr = made["tr"]
    assert sorted(made["names"]) == ["Mohamed", "Youssef"]
    assert tr.calls == ["pause", "resume", "finish:True"]
    assert tr.received == 2 * len(one_s)
    types = [m.get("state") or m.get("text") or m["type"] for m in fake.sent]
    assert types[0] == "listening" and types[-1] == "done"
    assert "chunk32000" in types and "chunk64000" in types and "paused" in types and "finalizing" in types
    assert len(storage.keys) == 1 and jobs[0][0] == "process_recording" and fake.closed


async def test_live_endpoint_disconnect_does_not_flush(client, ws, live_env):
    made, storage, _ = live_env
    wid = ws["id"]
    mid = (await client.post(f"/api/v1/workspaces/{wid}/meetings", json={"title": "Sync"})).json()["id"]
    fake = FakeWS(client.cookies[ACCESS_COOKIE], [{"type": "websocket.receive", "bytes": silence(2)}])
    await live_api.live(fake, uuid.UUID(wid), uuid.UUID(mid))
    assert made["tr"].calls == ["finish:False"] and made["names"] == []
    assert len(storage.keys) == 1 and fake.sent[-1]["type"] == "done"
