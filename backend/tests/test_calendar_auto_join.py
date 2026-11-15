import asyncio
import logging
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, update

from app.api import calendar as calendar_api
from app.bot import auto_join
from app.bot import calendar as calendar_mod
from app.bot.calendar import CalendarError, fetch_ics, parse_events
from app.core.config import get_settings
from app.models import Meeting
from app.workers import queue
from tests.conftest import new_client, register

NOW = datetime(2026, 11, 16, 8, 59, 30, tzinfo=UTC)
MEET = "https://meet.google.com/abc-defg-hij"


def ical(*events: str) -> bytes:
    return ("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + "".join(events) + "END:VCALENDAR\r\n").encode()


def vevent(uid: str, start: datetime, organizer="ahmed@example.com", meet=MEET, extra="") -> str:
    fmt = "%Y%m%dT%H%M%SZ"
    lines = [f"UID:{uid}", f"DTSTART:{start:{fmt}}", f"DTEND:{start + timedelta(minutes=30):{fmt}}",
             "SUMMARY:Sync", f"ORGANIZER;CN=Org:mailto:{organizer}"]
    if meet:
        lines.append(f"X-GOOGLE-CONFERENCE:{meet}")
    return "BEGIN:VEVENT\r\n" + "\r\n".join(lines) + "\r\n" + extra + "END:VEVENT\r\n"


class FakeRedis:
    def __init__(self):
        self.keys = {}

    async def set(self, k, v, ex=None, nx=False):
        if nx and k in self.keys:
            return None
        self.keys[k] = v
        return True


@pytest.fixture
def sent():
    jobs = []

    async def fake_enqueue(job, *args):
        jobs.append((job, args))

    old = queue.enqueue
    queue.set_enqueue(fake_enqueue)
    yield jobs
    queue.set_enqueue(old)


async def opt_in(client, ws_id):
    r = await client.put(f"/api/v1/workspaces/{ws_id}/calendar/mine", json={"on": True})
    assert r.status_code == 200 and r.json() == {"mine": True}, r.text


@pytest.fixture
async def auto_ws(client, ws):
    """Acme with auto-join on, and Ahmed (its owner) sending his invites there."""
    r = await client.patch(f"/api/v1/workspaces/{ws['id']}", json={"name": "Acme", "calendar_auto_join": True})
    assert r.status_code == 200 and r.json()["calendar_auto_join"] is True
    await opt_in(client, ws["id"])
    return ws


def test_recurring_series_skips_cancelled_occurrences_and_keeps_keys_when_moved():
    start = datetime(2026, 11, 16, 9, tzinfo=UTC)
    series = vevent("standup", start, extra="RRULE:FREQ=DAILY;COUNT=3\r\n")
    cancelled = ("BEGIN:VEVENT\r\nUID:standup\r\nRECURRENCE-ID:20261117T090000Z\r\n"
                 "DTSTART:20261117T090000Z\r\nDTEND:20261117T093000Z\r\nSTATUS:CANCELLED\r\nEND:VEVENT\r\n")
    moved = ("BEGIN:VEVENT\r\nUID:standup\r\nRECURRENCE-ID:20261118T090000Z\r\n"
             "DTSTART:20261118T140000Z\r\nDTEND:20261118T143000Z\r\nEND:VEVENT\r\n")
    events = parse_events(ical(series, cancelled, moved), start - timedelta(hours=1), start + timedelta(days=5))
    assert [(e.key, e.start.hour) for e in events] == [
        ("standup|2026-11-16T09:00:00+00:00", 9),
        ("standup|2026-11-18T09:00:00+00:00", 14),
    ]
    assert events[1].meet_url == MEET and events[1].organizer_email == "ahmed@example.com"  # from the series


async def test_due_invite_from_member_creates_one_meeting_and_queues_the_bot(auto_ws, session, sent):
    ics, redis = ical(vevent("e1", NOW + timedelta(seconds=30))), FakeRedis()
    first = await auto_join.poll_once(redis, now=NOW, ics=ics)
    again = await auto_join.poll_once(redis, now=NOW + timedelta(minutes=2), ics=ics)
    assert len(first) == 1 and again == []
    m = await session.get(Meeting, first[0])
    assert str(m.workspace_id) == auto_ws["id"] and m.title == "Sync" and m.bot_status == "queued"
    assert [(job, args[0], args[2]) for job, args in sent] == [("run_bot", str(m.id), MEET)]


async def test_deleting_the_auto_created_meeting_does_not_send_the_bot_again(client, auto_ws, sent):
    ics, redis = ical(vevent("e1", NOW + timedelta(seconds=30))), FakeRedis()
    [mid] = await auto_join.poll_once(redis, now=NOW, ics=ics)
    r = await client.delete(f"/api/v1/workspaces/{auto_ws['id']}/meetings/{mid}")
    assert r.status_code == 204, r.text
    assert await auto_join.poll_once(redis, now=NOW + timedelta(minutes=2), ics=ics) == []
    assert len(sent) == 1


async def test_a_call_the_bot_was_sent_to_by_hand_gets_no_second_bot_even_after_it_leaves(
    client, auto_ws, session, sent
):
    wid = auto_ws["id"]
    mid = (await client.post(f"/api/v1/workspaces/{wid}/meetings", json={"title": "Sync"})).json()["id"]
    r = await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/bot", json={"meet_url": MEET + "?authuser=1"})
    assert r.status_code == 202, r.text
    ics, redis = ical(vevent("e1", NOW + timedelta(seconds=30))), FakeRedis()
    assert await auto_join.poll_once(redis, now=NOW, ics=ics) == []
    await session.execute(update(Meeting).values(bot_status="failed", bot_error="Removed"))
    await session.commit()
    assert await auto_join.poll_once(redis, now=NOW + timedelta(minutes=2), ics=ics) == []
    assert len(sent) == 1  # only the bot sent by hand


async def test_invites_are_skipped_unless_the_organizer_opted_in_and_auto_join_is_on(client, ws, session, sent):
    soon = NOW + timedelta(seconds=30)
    ics = ical(vevent("e1", soon), vevent("e2", soon, organizer="someone@else.com"))
    await opt_in(client, ws["id"])  # Ahmed opted in, but nobody turned auto-join on
    assert await auto_join.poll_once(FakeRedis(), now=NOW, ics=ics) == []
    await client.patch(f"/api/v1/workspaces/{ws['id']}", json={"name": "Acme", "calendar_auto_join": True})
    await client.put(f"/api/v1/workspaces/{ws['id']}/calendar/mine", json={"on": False})
    assert await auto_join.poll_once(FakeRedis(), now=NOW, ics=ics) == []
    assert await session.scalar(select(Meeting.id)) is None


async def test_another_admin_adding_the_organizer_cannot_redirect_their_meetings(client, ws, session, sent):
    await opt_in(client, ws["id"])  # Ahmed sends invites to Acme, where auto-join is still off
    async with new_client() as other:
        await register(other, email="sara@example.com", name="Sara")
        theirs = (await other.post("/api/v1/workspaces", json={"name": "Other"})).json()["id"]
        await other.post(f"/api/v1/workspaces/{theirs}/members",
                         json={"display_name": "Ahmed", "email": "ahmed@example.com"})
        await other.patch(f"/api/v1/workspaces/{theirs}", json={"name": "Other", "calendar_auto_join": True})
        ics = ical(vevent("e1", NOW + timedelta(seconds=30)))
        assert await auto_join.poll_once(FakeRedis(), now=NOW, ics=ics) == []
    assert await session.scalar(select(Meeting.id)) is None


async def test_two_pollers_send_the_bot_to_an_occurrence_once(auto_ws, session, sent):
    [event] = parse_events(ical(vevent("e1", NOW + timedelta(seconds=30))), NOW, NOW + timedelta(hours=1))
    redis = FakeRedis()
    results = await asyncio.gather(auto_join.join(redis, event, NOW), auto_join.join(redis, event, NOW))
    assert sum(r is not None for r in results) == 1 and len(sent) == 1


async def test_fetch_errors_never_include_the_secret_address():
    with pytest.raises(CalendarError) as e:
        await fetch_ics("https://127.0.0.1:1/calendar/ical/private-s3cret/basic.ics")
    assert "s3cret" not in str(e.value) and e.value.__cause__ is None and e.value.__suppress_context__


async def test_successful_fetch_never_logs_the_secret_address(monkeypatch, caplog):
    import app.workers.bot  # noqa: F401 -- the bot worker's logging setup is what's under test

    real_client = httpx.AsyncClient
    transport = httpx.MockTransport(lambda request: httpx.Response(200, content=ical()))
    monkeypatch.setattr(calendar_mod.httpx, "AsyncClient", lambda **kw: real_client(transport=transport, **kw))
    caplog.set_level(logging.INFO)
    assert await fetch_ics("https://calendar.google.com/calendar/ical/x/private-s3cret/basic.ics")
    assert "s3cret" not in caplog.text


async def test_settings_lists_only_invites_from_members_who_chose_this_workspace(client, ws, monkeypatch):
    monkeypatch.setattr(get_settings(), "bot_calendar_ics_url", "https://example.invalid/basic.ics")
    soon = datetime.now(UTC) + timedelta(hours=1)
    events = parse_events(ical(vevent("ours", soon), vevent("theirs", soon, organizer="someone@else.com")),
                          soon - timedelta(hours=1), soon + timedelta(hours=1))

    async def cached():
        return {"ok": True, "at": datetime.now(UTC).isoformat()}, events

    monkeypatch.setattr(calendar_api, "_cached", cached)
    url = f"/api/v1/workspaces/{ws['id']}/calendar"
    assert (await client.get(url)).json()["upcoming"] == []  # Ahmed hasn't opted in yet
    await opt_in(client, ws["id"])
    body = (await client.get(url)).json()
    assert body["mine"] is True
    assert [(u["organizer_email"], u["will_join"]) for u in body["upcoming"]] == [("ahmed@example.com", False)]


async def test_renaming_a_workspace_keeps_auto_join_on(client, auto_ws):
    r = await client.patch(f"/api/v1/workspaces/{auto_ws['id']}", json={"name": "Acme 2"})
    assert r.json()["calendar_auto_join"] is True
