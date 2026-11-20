"""Settings → Calendar auto-join: whose invites land here, and the upcoming ones.

The bot worker reads the calendar and caches the parsed events in Redis (app/bot/auto_join.py).
Each member chooses, for themselves, which workspace their invites go to (PUT .../calendar/mine).
A workspace only lists invites from members who chose it, so it never sees anyone else's meetings.
"""

import json
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter
from pydantic import BaseModel
from redis.asyncio import Redis
from sqlalchemy import select

from app.bot.auto_join import STATUS_KEY, UPCOMING_KEY, opted_in_emails
from app.bot.calendar import CalendarEvent
from app.core.config import get_settings
from app.core.deps import Member, SessionDep, Viewer
from app.models import Meeting, User, Workspace

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["calendar"])


class UpcomingOut(BaseModel):
    title: str
    start: datetime
    end: datetime
    organizer_email: str | None
    meet_url: str | None
    meeting_id: uuid.UUID | None  # set once the bot was sent
    will_join: bool


class CalendarOut(BaseModel):
    configured: bool  # BOT_CALENDAR_ICS_URL is set
    enabled: bool  # an admin turned auto-join on for this workspace
    mine: bool  # the caller sends their invites here
    mine_elsewhere: bool  # the caller sends them to another workspace
    synced_at: datetime | None
    error: str | None
    upcoming: list[UpcomingOut]


class MineIn(BaseModel):
    on: bool


async def _cached() -> tuple[dict | None, list[CalendarEvent]]:
    redis = Redis.from_url(get_settings().redis_url)
    try:
        status_raw, upcoming_raw = await redis.mget(STATUS_KEY, UPCOMING_KEY)
    finally:
        await redis.aclose()
    events = [CalendarEvent.from_json(d) for d in json.loads(upcoming_raw)] if upcoming_raw else []
    return (json.loads(status_raw) if status_raw else None), events


@router.get("/calendar", response_model=CalendarOut)
async def calendar(workspace_id: uuid.UUID, me: Viewer, session: SessionDep):
    ws = await session.get(Workspace, workspace_id)
    chosen = (await session.get(User, me.user_id)).calendar_workspace_id
    out = CalendarOut(configured=bool(get_settings().bot_calendar_ics_url), enabled=ws.calendar_auto_join,
                      mine=chosen == ws.id, mine_elsewhere=chosen is not None and chosen != ws.id,
                      synced_at=None, error=None, upcoming=[])
    if not out.configured:
        return out
    status, events = await _cached()
    if status is None:
        out.error = "The bot worker hasn't read the calendar yet. Check that it's running."
        return out
    out.synced_at, out.error = datetime.fromisoformat(status["at"]), status.get("error")

    now = datetime.now(UTC)
    senders = await opted_in_emails(session, ws.id)
    events = [e for e in events if e.end > now and e.organizer_email in senders]
    sent = dict((await session.execute(
        select(Meeting.calendar_event_key, Meeting.id)
        .where(Meeting.workspace_id == ws.id, Meeting.calendar_event_key.in_([e.key for e in events]))
    )).all()) if events else {}
    for e in events:
        mid = sent.get(e.key)
        out.upcoming.append(UpcomingOut(
            title=e.title, start=e.start, end=e.end, organizer_email=e.organizer_email, meet_url=e.meet_url,
            meeting_id=mid, will_join=ws.calendar_auto_join and bool(e.meet_url) and mid is None,
        ))
    return out


@router.put("/calendar/mine")
async def set_mine(workspace_id: uuid.UUID, body: MineIn, me: Member, session: SessionDep) -> dict:
    """Send the caller's own invites to this workspace (one workspace per person), or stop."""
    user = await session.get(User, me.user_id)
    if body.on:
        user.calendar_workspace_id = workspace_id
    elif user.calendar_workspace_id == workspace_id:
        user.calendar_workspace_id = None
    await session.commit()
    return {"mine": user.calendar_workspace_id == workspace_id}
