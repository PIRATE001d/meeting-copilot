"""Reads the notetaker account's Google Calendar through its secret iCal address.

Google Calendar → Settings → the notetaker's calendar → Integrate calendar → "Secret address in iCal
format". The address grants read access to the whole calendar, so it is treated like a password:
it never appears in logs, errors or API responses.
"""

import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import httpx
import icalendar
import recurring_ical_events

MAX_ICS_BYTES = 5 * 1024 * 1024
TIMEOUT = httpx.Timeout(15.0)
MEET_LINK = re.compile(r"https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}", re.IGNORECASE)


class CalendarError(Exception):
    """A problem worth showing in Settings. The message never contains the calendar address."""


@dataclass(frozen=True)
class CalendarEvent:
    key: str  # stable per occurrence: the event UID, plus the original start for recurring events
    title: str
    start: datetime
    end: datetime
    organizer_email: str | None
    meet_url: str | None

    def as_json(self) -> dict:
        return {"key": self.key, "title": self.title, "start": self.start.isoformat(),
                "end": self.end.isoformat(), "organizer_email": self.organizer_email, "meet_url": self.meet_url}

    @classmethod
    def from_json(cls, d: dict) -> "CalendarEvent":
        return cls(key=d["key"], title=d["title"], start=datetime.fromisoformat(d["start"]),
                   end=datetime.fromisoformat(d["end"]), organizer_email=d.get("organizer_email"),
                   meet_url=d.get("meet_url"))


async def fetch_ics(url: str) -> bytes:
    if not url.lower().startswith("https://"):
        raise CalendarError("BOT_CALENDAR_ICS_URL must be an https:// address.")
    try:
        # No redirects: Google serves the address directly, and following one could leave https.
        async with httpx.AsyncClient(timeout=TIMEOUT) as client, client.stream("GET", url) as r:
            if r.status_code in (401, 403, 404):
                raise CalendarError(f"Google rejected the calendar address (HTTP {r.status_code}). "
                                    "Copy the secret iCal address again; it changes when it's reset.")
            if r.status_code >= 300:
                raise CalendarError(f"Couldn't fetch the calendar (HTTP {r.status_code}).")
            body = bytearray()
            async for chunk in r.aiter_bytes():
                body += chunk
                if len(body) > MAX_ICS_BYTES:
                    raise CalendarError("The calendar is larger than 5 MB.")
            return bytes(body)
    except CalendarError:
        raise
    except Exception as e:  # noqa: BLE001 -- httpx also raises non-HTTPError types (InvalidURL) for a bad address
        # httpx messages can include the URL, so only the error type is kept, and the chain is cut.
        raise CalendarError(f"Couldn't fetch the calendar ({type(e).__name__}).") from None


def _utc(v: datetime | date) -> datetime | None:
    if not isinstance(v, datetime):
        return None  # all-day event: no start time to join at
    return (v if v.tzinfo else v.replace(tzinfo=UTC)).astimezone(UTC)


def _email(organizer) -> str | None:
    if organizer is None:
        return None
    v = str(organizer).strip()
    v = v[7:] if v.lower().startswith("mailto:") else v
    return v.lower() or None


def _meet_url(*components) -> str | None:
    """The first Meet link on the event: Google's conference field first, then location, description."""
    for c in components:
        for prop in ("X-GOOGLE-CONFERENCE", "LOCATION", "DESCRIPTION"):
            m = MEET_LINK.search(str(c.get(prop) or ""))
            if m:
                return m.group(0).lower()  # same canonical form as normalize_meet_url
    return None


def parse_events(ics: bytes, start: datetime, end: datetime) -> list[CalendarEvent]:
    """Occurrences overlapping [start, end), recurring series expanded, cancelled ones dropped."""
    try:
        cal = icalendar.Calendar.from_ical(ics)
        occurrences = recurring_ical_events.of(cal).between(start, end)
    except Exception as e:  # noqa: BLE001 -- icalendar and its expander raise many unrelated error types on bad input
        raise CalendarError(f"The calendar address didn't return a valid calendar ({type(e).__name__}).") from None

    masters, overridden = {}, set()
    for c in cal.walk("VEVENT"):
        uid = str(c.get("UID") or "")
        if "RECURRENCE-ID" in c:
            overridden.add(uid)
        else:
            masters[uid] = c

    out = []
    for ev in occurrences:
        uid = str(ev.get("UID") or "")
        if not uid or str(ev.get("STATUS") or "").upper() == "CANCELLED":
            continue
        s = _utc(ev["DTSTART"].dt)
        if s is None:
            continue
        e = _utc(ev["DTEND"].dt) if "DTEND" in ev else None
        e = e if e and e > s else s + timedelta(hours=1)
        master = masters.get(uid, ev)
        recurring = uid in overridden or "RRULE" in master or "RDATE" in master
        rid = ev.get("RECURRENCE-ID")
        original = _utc(rid.dt) if recurring and rid is not None else None
        out.append(CalendarEvent(
            key=f"{uid}|{original.isoformat()}" if original else uid,
            title=(str(ev.get("SUMMARY") or master.get("SUMMARY") or "").strip() or "Calendar meeting")[:300],
            start=s,
            end=e,
            organizer_email=_email(ev.get("ORGANIZER") or master.get("ORGANIZER")),
            meet_url=_meet_url(ev, master),
        ))
    return sorted(out, key=lambda x: x.start)
