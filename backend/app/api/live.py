"""Live transcription over WebSocket.

Protocol (shared with the future browser extension and desktop app):
  client → server
    binary frames: raw PCM, 16 kHz, mono, signed 16-bit little-endian
    text frames (JSON): {"type": "start"} | {"type": "pause"} | {"type": "resume"} | {"type": "stop"}
  server → client
    {"type": "status", "state": "listening|paused|finalizing|done|error", "message"?: str}
    {"type": "segment", "start_ms": int, "end_ms": int, "text": str}      (committed)
    {"type": "partial", "start_ms": int, "text": str}                    (may still change)
    {"type": "done", "meeting_id": str}

Live text is a preview. On stop, the full recording is stored and goes through the batch pipeline
(re-transcription with word timestamps, diarization, extraction), which becomes the record of truth.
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

import numpy as np
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.core import db
from app.core.deps import ACCESS_COOKIE
from app.core.security import decode_access_token
from app.models import Meeting, MeetingParticipant, Recording, WorkspaceMember
from app.providers.storage import get_storage
from app.providers.stt.faster_whisper import get_stt
from app.workers import queue

log = logging.getLogger(__name__)
router = APIRouter(tags=["live"])

SR = 16000
MIN_WINDOW_S = 6.0
FORCE_COMMIT_S = 20.0


class LiveSession:
    def __init__(self, ws: WebSocket, language: str | None, hotwords: str | None):
        self.ws = ws
        self.language = language
        self.hotwords = hotwords
        self.pcm = bytearray()  # full recording
        self.committed_samples = 0  # audio before this point has been finalized
        self.paused = False
        self.busy = False
        self.stt = get_stt()
        self.captions: list[dict] | None = None  # sent by the notetaker bot
        self.call_participants: list[str] | None = None

    @property
    def total_samples(self) -> int:
        return len(self.pcm) // 2

    async def send(self, msg: dict):
        try:
            await self.ws.send_text(json.dumps(msg))
        except Exception:
            pass

    async def maybe_transcribe(self, final: bool = False):
        pending = self.total_samples - self.committed_samples
        if self.busy or (pending < MIN_WINDOW_S * SR and not final) or pending <= SR * 0.3:
            return
        self.busy = True
        try:
            start = self.committed_samples
            audio = np.frombuffer(bytes(self.pcm[start * 2:]), dtype=np.int16).astype(np.float32) / 32768.0
            segs = await asyncio.to_thread(self.stt.transcribe_array, audio, self.language, self.hotwords)
            offset_ms = start * 1000 // SR
            commit_all = final or pending >= FORCE_COMMIT_S * SR
            # The last segment may be cut mid-sentence, so it is re-transcribed with the next
            # window unless the window is final or has grown too long.
            to_commit = segs if commit_all else segs[:-1]
            for sg in to_commit:
                await self.send({"type": "segment", "start_ms": offset_ms + int(sg.start * 1000),
                                 "end_ms": offset_ms + int(sg.end * 1000), "text": sg.text})
            if not segs:
                if commit_all:  # long silence: drop it from the pending window
                    self.committed_samples = start + len(audio)
            elif commit_all:
                self.committed_samples = start + len(audio)
            else:
                last = segs[-1]
                self.committed_samples = start + int(last.start * SR)
                await self.send({"type": "partial", "start_ms": offset_ms + int(last.start * 1000), "text": last.text})
        except Exception as e:
            log.exception("live transcription failed")
            await self.send({"type": "status", "state": "error", "message": str(e)[:300]})
        finally:
            self.busy = False


async def _auth(ws: WebSocket, workspace_id: uuid.UUID, meeting_id: uuid.UUID):
    auth = ws.headers.get("authorization", "")
    token = (auth[7:].strip() if auth.lower().startswith("bearer ") else None) or ws.query_params.get("token") or ws.cookies.get(ACCESS_COOKIE)
    user_id = decode_access_token(token) if token else None
    if not user_id:
        return None
    async with db.sessionmaker()() as s:
        member = await s.scalar(select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id))
        meeting = await s.get(Meeting, meeting_id)
        if not member or member.role == "viewer" or not meeting or meeting.workspace_id != workspace_id:
            return None
        parts = (await s.scalars(select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting_id))).all()
        return meeting, ", ".join(p.display_name for p in parts) or None


@router.websocket("/api/v1/workspaces/{workspace_id}/meetings/{meeting_id}/live")
async def live(ws: WebSocket, workspace_id: uuid.UUID, meeting_id: uuid.UUID):
    auth = await _auth(ws, workspace_id, meeting_id)
    if auth is None:
        await ws.close(code=4401)
        return
    meeting, hotwords = auth
    if meeting.status in ("processing", "recording"):
        await ws.accept()
        await ws.send_text(json.dumps({"type": "status", "state": "error", "message": "Meeting is busy"}))
        await ws.close(code=4409)
        return
    await ws.accept()
    sess = LiveSession(ws, meeting.language_hint, hotwords)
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
                    if not sess.busy:
                        asyncio.create_task(sess.maybe_transcribe())
            elif msg.get("text"):
                try:
                    ctrl = json.loads(msg["text"]).get("type")
                except (json.JSONDecodeError, AttributeError):
                    continue
                if ctrl == "pause":
                    sess.paused = True
                    await sess.send({"type": "status", "state": "paused"})
                elif ctrl in ("resume", "start"):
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
    while sess.busy:
        await asyncio.sleep(0.1)
    if stopped:
        await sess.maybe_transcribe(final=True)
    if sess.total_samples < SR:  # under a second of audio
        await _set_status(meeting_id, "draft")
        await sess.send({"type": "status", "state": "done", "message": "No audio captured"})
        await _close(ws)
        return
    source = "bot" if ws.query_params.get("source") == "bot" else "live_mic"
    rec_id = await _store_recording(meeting_id, bytes(sess.pcm), source, sess.captions, sess.call_participants)
    async with db.sessionmaker()() as s:
        m = await s.get(Meeting, meeting_id)
        m.status, m.processing_stage, m.processing_progress = "processing", "queued", 0.0
        await s.commit()
    await queue.submit("process_recording", str(meeting_id), str(rec_id), True)
    await sess.send({"type": "done", "meeting_id": str(meeting_id)})
    await _close(ws)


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
                           captions: list | None = None, participants: list | None = None) -> uuid.UUID:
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
                        captions=captions, call_participants=participants))
        await s.commit()
    return rec_id
