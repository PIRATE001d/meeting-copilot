"""Live transcription over WebSocket.

Protocol (shared with the future browser extension and desktop app):
  client → server
    binary frames: raw PCM, 16 kHz, mono, signed 16-bit little-endian
    text frames (JSON): {"type": "start"} | {"type": "pause"} | {"type": "resume"} | {"type": "stop"}
  server → client
    {"type": "status", "state": "listening|paused|finalizing|done|error", "message"?: str}
    {"type": "segment", "start_ms": int, "end_ms": int, "text": str,
     "speaker"?: int, "confidence"?: float}                              (committed)
    {"type": "partial", "start_ms": int, "text": str, "speaker"?: int}  (may still change; replaces
                                                                          the previous partial)
    {"type": "utterance_end"}                (optional: the speaker paused; lets the UI break turns)
    {"type": "done", "meeting_id": str}

  Segments may also carry "speaker_name": the Meet caption name of whoever said it (bot only).

Watching: GET .../live/watch is a read-only WebSocket for anyone else with the meeting open. It
sends {"type": "snapshot", "state", "segments": [...], "partial"} with what was said so far, then
the same events as the streaming client, and closes after "done". With nothing streaming it sends
{"type": "status", "state": "idle"} and closes.

  `speaker` is a per-session diarization index (0, 1, ...) and only appears when the live engine
  diarizes (Deepgram). Clients must ignore unknown fields and message types. Timestamps are
  relative to the start of the stored recording (paused audio is not part of it).

Engine: LIVE_STT=deepgram streams to Deepgram (needs DEEPGRAM_API_KEY); otherwise, or when Deepgram
is unreachable, a local faster-whisper rolling window is used (see app/providers/stt/live.py).

On stop the full recording is stored. When the live engine was reliable (Deepgram the whole way,
no whisper fallback) its segments are stored with it and become the transcript: the pipeline skips
re-transcription and goes straight to speaker names and extraction. Otherwise the batch pipeline
re-transcribes the recording.
Auth: access-token cookie, or ?token=<access token> for non-browser clients.
"""

import asyncio
import json
import logging
import tempfile
import uuid
import wave
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.api.live_hub import hub
from app.bot.captions import speaker_for_segment
from app.core import db
from app.core.config import get_settings
from app.core.deps import ACCESS_COOKIE
from app.core.security import decode_access_token
from app.models import Meeting, MeetingParticipant, Recording, WorkspaceMember
from app.providers.storage import get_storage
from app.providers.stt.live import LiveTranscriber, make_live_transcriber
from app.workers import queue

log = logging.getLogger(__name__)
router = APIRouter(tags=["live"])

SR = 16000


class LiveSession:
    def __init__(self, ws: WebSocket, transcriber: LiveTranscriber, meeting_id: uuid.UUID | None = None):
        self.ws = ws
        self.transcriber = transcriber
        self.meeting_id = meeting_id
        self.segments: list[dict] = []  # committed live segments: the transcript when reliable
        self.pcm = bytearray()  # full recording
        self.paused = False
        self.captions: list[dict] | None = None  # sent by the notetaker bot
        self.call_participants: list[str] | None = None

    @property
    def total_samples(self) -> int:
        return len(self.pcm) // 2

    async def _send_own(self, msg: dict):
        try:
            await self.ws.send_text(json.dumps(msg))
        except Exception:
            pass

    async def send(self, msg: dict):
        if self.meeting_id:
            hub.publish(self.meeting_id, msg)
        await self._send_own(msg)

    async def pump(self):
        """Forward transcriber events to the client (and viewers) until the transcriber finishes."""
        async for ev in self.transcriber.events():
            if ev.get("type") == "segment":
                if self.captions and (name := speaker_for_segment(ev["start_ms"], ev["end_ms"], ev["text"], self.captions)):
                    ev = {**ev, "speaker_name": name}
                self.segments.append(ev)
            await self.send(ev)


async def _auth(ws: WebSocket, workspace_id: uuid.UUID, meeting_id: uuid.UUID, allow_viewer: bool = False):
    auth = ws.headers.get("authorization", "")
    token = (auth[7:].strip() if auth.lower().startswith("bearer ") else None) or ws.query_params.get("token") or ws.cookies.get(ACCESS_COOKIE)
    user_id = decode_access_token(token) if token else None
    if not user_id:
        return None
    async with db.sessionmaker()() as s:
        member = await s.scalar(select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id))
        meeting = await s.get(Meeting, meeting_id)
        if not member or (member.role == "viewer" and not allow_viewer) or not meeting or meeting.workspace_id != workspace_id:
            return None
        parts = (await s.scalars(select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting_id))).all()
        return meeting, [p.display_name for p in parts]


@router.websocket("/api/v1/workspaces/{workspace_id}/meetings/{meeting_id}/live")
async def live(ws: WebSocket, workspace_id: uuid.UUID, meeting_id: uuid.UUID):
    auth = await _auth(ws, workspace_id, meeting_id)
    if auth is None:
        await ws.close(code=4401)
        return
    meeting, participant_names = auth
    if meeting.status in ("processing", "recording"):
        await ws.accept()
        await ws.send_text(json.dumps({"type": "status", "state": "error", "message": "Meeting is busy"}))
        await ws.close(code=4409)
        return
    await ws.accept()
    hub.open(meeting_id)
    sess = LiveSession(ws, make_live_transcriber(meeting.language_hint, participant_names), meeting_id)
    await sess.transcriber.start()
    pump = asyncio.create_task(sess.pump())
    await _set_status(meeting_id, "recording")
    await sess.send({"type": "status", "state": "listening"})
    stopped = False
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if msg.get("bytes") is not None:
                if not sess.paused:
                    sess.pcm.extend(msg["bytes"])
                    await sess.transcriber.send_audio(msg["bytes"])
            elif msg.get("text"):
                try:
                    ctrl = json.loads(msg["text"]).get("type")
                except (json.JSONDecodeError, AttributeError):
                    continue
                if ctrl == "pause":
                    sess.paused = True
                    await sess.transcriber.pause()
                    await sess.send({"type": "status", "state": "paused"})
                elif ctrl in ("resume", "start"):
                    if sess.paused:
                        await sess.transcriber.resume()
                    sess.paused = False
                    await sess.send({"type": "status", "state": "listening"})
                elif ctrl == "captions":
                    body = json.loads(msg["text"])
                    sess.captions = [c for c in body.get("items", []) if isinstance(c, dict)][:20000]
                    sess.call_participants = [str(n) for n in body.get("participants", [])][:200]
                elif ctrl == "stop":
                    stopped = True
                    break
    except WebSocketDisconnect:
        pass

    # Finalize (also on unexpected disconnect, so no audio is lost)
    await sess.send({"type": "status", "state": "finalizing"})
    await sess.transcriber.finish(flush=stopped)
    await pump
    if sess.total_samples < SR:  # under a second of audio
        await _set_status(meeting_id, "draft")
        await sess.send({"type": "status", "state": "done", "message": "No audio captured"})
        hub.close(meeting_id)
        await _close(ws)
        return
    source = "bot" if ws.query_params.get("source") == "bot" else "live_mic"
    use_live = get_settings().live_as_final and getattr(sess.transcriber, "reliable", False) and bool(sess.segments)
    rec_id = await _store_recording(meeting_id, bytes(sess.pcm), source, sess.captions, sess.call_participants,
                                    live_segments=sess.segments if use_live else None)
    async with db.sessionmaker()() as s:
        m = await s.get(Meeting, meeting_id)
        m.status, m.processing_stage, m.processing_progress = "processing", "queued", 0.0
        await s.commit()
    await queue.submit("process_recording", str(meeting_id), str(rec_id), True)
    await sess.send({"type": "done", "meeting_id": str(meeting_id)})
    hub.close(meeting_id)
    await _close(ws)


@router.websocket("/api/v1/workspaces/{workspace_id}/meetings/{meeting_id}/live/watch")
async def watch(ws: WebSocket, workspace_id: uuid.UUID, meeting_id: uuid.UUID):
    """Read-only view of the meeting's live session (the bot's, or a recorder in another tab)."""
    if await _auth(ws, workspace_id, meeting_id, allow_viewer=True) is None:
        await ws.close(code=4401)
        return
    await ws.accept()
    snapshot, q = hub.subscribe(meeting_id)
    if snapshot is None:
        await _send(ws, {"type": "status", "state": "idle"})
        hub.unsubscribe(meeting_id, q)
        await _close(ws)
        return

    async def watch_disconnect():
        while (await ws.receive())["type"] != "websocket.disconnect":
            pass

    gone = asyncio.create_task(watch_disconnect())
    try:
        await _send(ws, snapshot)
        while True:
            nxt = asyncio.create_task(q.get())
            done, _ = await asyncio.wait({nxt, gone}, return_when=asyncio.FIRST_COMPLETED)
            if gone in done:
                nxt.cancel()
                break
            ev = nxt.result()
            if ev is None:
                break
            await _send(ws, ev)
    finally:
        gone.cancel()
        hub.unsubscribe(meeting_id, q)
        await _close(ws)


async def _send(ws: WebSocket, msg: dict):
    try:
        await ws.send_text(json.dumps(msg))
    except Exception:
        pass


async def _close(ws: WebSocket):
    try:
        await ws.close()
    except Exception:
        pass


async def _set_status(meeting_id: uuid.UUID, status: str):
    async with db.sessionmaker()() as s:
        m = await s.get(Meeting, meeting_id)
        m.status = status
        if status == "recording" and not m.started_at:
            m.started_at = datetime.now(UTC)
        await s.commit()


async def _store_recording(meeting_id: uuid.UUID, pcm: bytes, source: str = "live_mic",
                           captions: list | None = None, participants: list | None = None,
                           live_segments: list | None = None) -> uuid.UUID:
    rec_id = uuid.uuid4()
    key = f"meetings/{meeting_id}/{rec_id}_original.wav"
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "live.wav"
        with wave.open(str(path), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(pcm)
        await get_storage().put_file(key, path)
    async with db.sessionmaker()() as s:
        s.add(Recording(id=rec_id, meeting_id=meeting_id, original_key=key, filename="live-recording.wav",
                        mime="audio/wav", size_bytes=len(pcm) + 44, source=source,
                        captions=captions, call_participants=participants, live_segments=live_segments))
        await s.commit()
    return rec_id
