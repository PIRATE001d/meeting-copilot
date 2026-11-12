"""Fan-out of live transcription events to read-only viewers.

The `/live` WebSocket that streams audio (the notetaker bot, or the tab recorder in one browser tab)
publishes every event it sends to its own client here. Anyone else with the meeting open subscribes
through `/live/watch` and gets a snapshot of what was said so far, then the same events as they
happen.

In-process: the API runs as one uvicorn process. With several API processes this would need Redis
pub/sub instead.
"""

import asyncio
import logging
import time
import uuid

log = logging.getLogger(__name__)

QUEUE_SIZE = 500
KEEP_AFTER_DONE_S = 60  # a viewer that opens the page right after the call still sees the end


class _Channel:
    def __init__(self):
        self.segments: list[dict] = []
        self.partial: dict | None = None
        self.state = "listening"
        self.subscribers: set[asyncio.Queue] = set()
        self.ended_at: float | None = None

    def snapshot(self) -> dict:
        return {"type": "snapshot", "state": self.state, "segments": list(self.segments), "partial": self.partial}


class LiveHub:
    def __init__(self):
        self._channels: dict[uuid.UUID, _Channel] = {}

    def open(self, meeting_id: uuid.UUID) -> None:
        """A new streaming session starts: forget any earlier one for this meeting."""
        self._gc()
        old = self._channels.get(meeting_id)
        ch = _Channel()
        if old:
            ch.subscribers = old.subscribers  # viewers already waiting keep their connection
        self._channels[meeting_id] = ch

    def publish(self, meeting_id: uuid.UUID, ev: dict) -> None:
        ch = self._channels.get(meeting_id)
        if ch is None:
            return
        kind = ev.get("type")
        if kind == "segment":
            ch.segments.append(ev)
            ch.partial = None
        elif kind == "partial":
            ch.partial = ev
        elif kind == "utterance_end":
            ch.partial = None
        elif kind == "status" and ev.get("state") not in (None, "error"):
            ch.state = ev["state"]
        elif kind == "done":
            ch.state = "done"
            ch.ended_at = time.monotonic()
        for q in list(ch.subscribers):
            try:
                q.put_nowait(ev)
            except asyncio.QueueFull:  # a stuck viewer never slows the call down
                log.info("live viewer queue full; dropping an event")

    def close(self, meeting_id: uuid.UUID) -> None:
        """The streaming session ended (done or no audio): wake viewers so they can close."""
        ch = self._channels.get(meeting_id)
        if ch is None:
            return
        if ch.ended_at is None:
            ch.ended_at = time.monotonic()
            for q in list(ch.subscribers):
                try:
                    q.put_nowait({"type": "status", "state": "done"})
                except asyncio.QueueFull:
                    pass
        for q in list(ch.subscribers):
            try:
                q.put_nowait(None)  # end of stream
            except asyncio.QueueFull:
                pass

    def subscribe(self, meeting_id: uuid.UUID) -> tuple[dict | None, asyncio.Queue]:
        """Returns (snapshot or None when nothing is streaming, queue of later events)."""
        self._gc()
        q: asyncio.Queue = asyncio.Queue(maxsize=QUEUE_SIZE)
        ch = self._channels.get(meeting_id)
        if ch is None:
            return None, q
        ch.subscribers.add(q)
        if ch.ended_at is not None:
            q.put_nowait(None)
        return ch.snapshot(), q

    def unsubscribe(self, meeting_id: uuid.UUID, q: asyncio.Queue) -> None:
        ch = self._channels.get(meeting_id)
        if ch:
            ch.subscribers.discard(q)

    def _gc(self) -> None:
        now = time.monotonic()
        for mid in [m for m, ch in self._channels.items()
                    if ch.ended_at is not None and now - ch.ended_at > KEEP_AFTER_DONE_S and not ch.subscribers]:
            del self._channels[mid]


hub = LiveHub()
