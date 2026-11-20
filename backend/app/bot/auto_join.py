"""Calendar auto-join: send the notetaker to Meet events its Google account is invited to.

The bot worker polls the notetaker's calendar (app/bot/calendar.py) every BOT_CALENDAR_POLL_S. An
occurrence is joined when its start is within BOT_CALENDAR_JOIN_LEAD_S and it hasn't ended, and its
organizer is a user who chose a workspace for their invites (User.calendar_workspace_id), is still a
member there (not a viewer), and that workspace has auto-join on. The meeting goes to that
workspace, created as the organizer, exactly as if they had sent the bot. Only the user sets that
choice, so an admin who adds someone to a workspace can't redirect their meetings.

Nothing is stored before join time, so an event moved or cancelled before then needs no clean-up.
Each occurrence is handled once (a Redis key until it ends), so deleting the meeting the bot made
doesn't bring the bot back.
Settings reads the parsed calendar from Redis (UPCOMING_KEY); the address itself never leaves here.
"""

import asyncio
import json
import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

from app.bot.calendar import CalendarError, CalendarEvent, fetch_ics, parse_events
from app.core import activity, db
from app.core.config import get_settings
from app.models import BOT_ACTIVE, ROLE_RANK, Meeting, User, Workspace, WorkspaceMember

log = logging.getLogger(__name__)

UPCOMING_KEY = "mc:calendar:upcoming"
STATUS_KEY = "mc:calendar:status"
DONE_KEY = "mc:calendar:done:{}"
JOIN_ROLES = [r for r, rank in ROLE_RANK.items() if rank >= ROLE_RANK["member"]]


def _opted_in():
    """(workspace, user id, email) for each user whose chosen workspace they're still a member of."""
    return (
        select(Workspace, User.id, func.lower(User.email))
        .join(User, User.calendar_workspace_id == Workspace.id)
        .join(WorkspaceMember, (WorkspaceMember.workspace_id == Workspace.id) & (WorkspaceMember.user_id == User.id))
        .where(WorkspaceMember.role.in_(JOIN_ROLES))
    )


async def target_workspace(session, organizer_email: str):
    """(workspace, organizer user id) the organizer's invites are joined into, or None."""
    row = (await session.execute(
        _opted_in().where(func.lower(User.email) == organizer_email.lower(), Workspace.calendar_auto_join.is_(True))
    )).first()
    return (row[0], row[1]) if row else None


async def opted_in_emails(session, workspace_id: uuid.UUID) -> set[str]:
    """Emails of the members who send their invites to this workspace."""
    return {email for _, _, email in (await session.execute(_opted_in().where(Workspace.id == workspace_id))).all()}


async def join(redis, event: CalendarEvent, now: datetime) -> uuid.UUID | None:
    """Create the meeting and queue the bot. Returns the meeting id, or None when it's not ours to join."""
    from app.core.security import create_access_token
    from app.workers import queue

    if not event.meet_url or not event.organizer_email:
        return None
    s = get_settings()
    async with db.sessionmaker()() as session:
        if await session.scalar(select(Meeting.id).where(Meeting.calendar_event_key == event.key)):
            return None
        target = await target_workspace(session, event.organizer_email)
        if target is None:
            return None
        ws, user_id = target
        done = DONE_KEY.format(event.key)
        ttl = max(int((event.end - now).total_seconds()), 0) + 3600
        if not await redis.set(done, "1", ex=ttl, nx=True):
            return None  # handled already, even if that meeting or its bot was since removed
        if await session.scalar(select(Meeting.id).where(
            Meeting.workspace_id == ws.id, Meeting.bot_status.in_(BOT_ACTIVE),
            # A link pasted by hand may carry a query (?authuser=1); the calendar's never does.
            or_(Meeting.meet_url == event.meet_url, Meeting.meet_url.startswith(event.meet_url + "?")),
        )):
            return None  # someone already sent the bot to this call by hand; the key keeps it that way
        m = Meeting(workspace_id=ws.id, created_by=user_id, title=event.title, scheduled_at=event.start,
                    timezone=ws.timezone, meet_url=event.meet_url, bot_name=ws.bot_name or s.bot_default_name,
                    bot_status="queued", calendar_event_key=event.key)
        session.add(m)
        try:
            await session.flush()
            activity.log(session, workspace_id=ws.id, actor_user_id=user_id, entity_type="meeting",
                         entity_id=m.id, action="bot_sent", diff={"meet_url": {"from": None, "to": event.meet_url}})
            await session.commit()
        except IntegrityError:
            return None  # another bot worker made it first
        except Exception:
            await redis.delete(done)  # nothing was saved, so let the next poll try again
            raise
        meeting_id, workspace_id, bot_name = m.id, ws.id, m.bot_name
    # The bot streams as the organizer, like a bot they sent by hand (app/api/meetings.py send_bot).
    token = create_access_token(user_id, minutes=int(s.bot_max_hours * 60) + 30)
    try:
        await queue.submit("run_bot", str(meeting_id), str(workspace_id), event.meet_url, bot_name, token)
    except Exception:
        async with db.sessionmaker()() as session:
            if m := await session.get(Meeting, meeting_id):
                m.bot_status, m.bot_error = "failed", "Couldn't queue the notetaker. Send it again."
                await session.commit()
        raise
    log.info("calendar auto-join: queued the bot for meeting %s", meeting_id)
    return meeting_id


def due(event: CalendarEvent, now: datetime, lead: timedelta) -> bool:
    """Due from `lead` before the start (the caller widens it by one poll interval) until it ends."""
    return event.start - lead <= now < event.end


async def poll_once(redis, now: datetime | None = None, ics: bytes | None = None) -> list[uuid.UUID]:
    """Read the calendar, publish what's coming up for Settings, and join what's due."""
    s = get_settings()
    now = now or datetime.now(UTC)
    try:
        raw = ics if ics is not None else await fetch_ics(s.bot_calendar_ics_url or "")
        # Expanding a big calendar is CPU work; keep it off the loop the live bots stream on.
        events = await asyncio.to_thread(parse_events, raw, now, now + timedelta(hours=s.bot_calendar_lookahead_h))
    except CalendarError as e:
        await redis.set(STATUS_KEY, json.dumps({"ok": False, "error": str(e), "at": now.isoformat()}),
                        ex=s.bot_calendar_poll_s * 3)
        log.warning("calendar auto-join: %s", e)
        return []
    ttl = s.bot_calendar_poll_s * 3
    await redis.set(UPCOMING_KEY, json.dumps([e.as_json() for e in events]), ex=ttl)
    await redis.set(STATUS_KEY, json.dumps({"ok": True, "error": None, "at": now.isoformat(),
                                            "events": len(events)}), ex=ttl)
    # Polls are BOT_CALENDAR_POLL_S apart, so look one interval further ahead to never arrive late.
    lead = timedelta(seconds=s.bot_calendar_join_lead_s + s.bot_calendar_poll_s)
    joined = []
    for e in events:
        if due(e, now, lead):
            try:
                if mid := await join(redis, e, now):
                    joined.append(mid)
            except Exception:
                log.exception("calendar auto-join: couldn't send the bot to an event")
    return joined


async def run_forever(redis) -> None:
    """Bot worker background task. Off unless BOT_CALENDAR_ICS_URL is set."""
    s = get_settings()
    if not s.bot_calendar_ics_url:
        return
    while True:
        try:
            await poll_once(redis)
        except Exception:
            log.exception("calendar auto-join poll failed")
        await asyncio.sleep(s.bot_calendar_poll_s)
