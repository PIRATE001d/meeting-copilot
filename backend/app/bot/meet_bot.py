"""Google Meet notetaker bot.

Opens Chrome (Playwright), joins the Meet link as a visible participant with camera and mic off,
announces itself in the chat, turns on captions, captures the call audio inside the page, and
streams it to the live endpoint in ~128 ms chunks (Deepgram transcribes them as they arrive; the
captions sent every few seconds name the speakers). Leaves when asked, when everyone else has left, or when the
call ends. The rest (transcription, speaker labels, AI report) runs in the normal pipeline.
"""

import array
import asyncio
import base64
import json
import logging
import re
import time
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import websockets

from app.bot.browser import NotSignedIn, meeting_session, pool, refresh_session
from app.bot.captions import CaptionTracker
from app.core.config import BACKEND, get_settings

log = logging.getLogger(__name__)

INJECT_JS = (Path(__file__).parent / "inject.js").read_text()
MEET_URL = re.compile(r"^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?.*)?$")
ANNOUNCEMENT = (
    "Hi! I'm {name}. I'm taking notes for this meeting: it is transcribed and summarized "
    "for the team. You can remove me from the participants list at any time."
)

CAPTIONS_EVERY_S = 4

StatusFn = Callable[[str, str | None], Awaitable[None]]
StopFn = Callable[[], Awaitable[bool]]


class BotError(Exception):
    pass


MEET_CODE = re.compile(r"^(?:https?://)?meet\.google\.com/(?:[\w-]+/)*?([a-z]{3}-[a-z]{4}-[a-z]{3})(\?[^#\s]*)?(?:#.*)?$", re.I)


def normalize_meet_url(url: str) -> str:
    """Accepts any form of Meet link (with or without https://, extra path like /meet/, query)
    and returns the canonical https://meet.google.com/<code>[?query]."""
    m = MEET_CODE.match(url.strip())
    if not m:
        raise ValueError("Paste a Google Meet link like https://meet.google.com/abc-defg-hij")
    return f"https://meet.google.com/{m.group(1).lower()}{m.group(2) or ''}"


def in_english(url: str) -> str:
    """The link with hl=en: a signed-in account's language setting overrides the browser's,
    and the join step matches Meet's English labels."""
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k != "hl"] + [("hl", "en")]
    return urlunsplit(parts._replace(query=urlencode(query)))


async def _click_if_visible(page, pattern: str, timeout: int = 1500) -> bool:
    loc = page.get_by_role("button", name=re.compile(pattern, re.I)).first
    try:
        await loc.wait_for(state="visible", timeout=timeout)
        await loc.click()
        return True
    except Exception:
        return False


async def _visible(page, pattern: str, role: str = "button") -> bool:
    try:
        return await page.get_by_role(role, name=re.compile(pattern, re.I)).first.is_visible()
    except Exception:
        return False


async def _text_visible(page, pattern: str) -> bool:
    try:
        return await page.get_by_text(re.compile(pattern, re.I)).first.is_visible()
    except Exception:
        return False


async def run_meet_bot(
    *, meeting_id: uuid.UUID, workspace_id: uuid.UUID, url: str, bot_name: str, token: str,
    set_status: StatusFn, should_stop: StopFn,
) -> None:
    await set_status("launching", None)
    try:
        # Guest: a fresh context with no cookies, so no Google account is involved.
        # Signed in: a fresh context loaded with the notetaker account's saved session.
        session = meeting_session()
    except NotSignedIn as e:
        await set_status("failed", str(e))
        return
    try:
        ctx = await pool.new_context(session)
    except Exception as e:  # Chrome didn't start, or the session file is unreadable
        log.exception("could not open a browser context")
        await set_status("failed", f"The bot's browser didn't start: {type(e).__name__}: {e}")
        return
    try:
        await _run(ctx=ctx, signed_in=session is not None, meeting_id=meeting_id, workspace_id=workspace_id,
                   url=url, bot_name=bot_name, token=token, set_status=set_status, should_stop=should_stop)
    finally:
        if session is not None:
            await refresh_session(ctx)
        try:
            await ctx.close()
        except Exception:
            pass  # the shared Chrome went away; the pool starts a new one for the next meeting


async def _run(*, ctx, signed_in: bool, meeting_id, workspace_id, url, bot_name, token, set_status, should_stop):
    page = await ctx.new_page()
    audio_q: asyncio.Queue[bytes] = asyncio.Queue(maxsize=2000)
    tracker = CaptionTracker()
    clock = {"samples": 0, "last_sound_ms": 0, "peak": 0}

    def on_audio(b64: str) -> None:
        pcm = base64.b64decode(b64)
        clock["samples"] += len(pcm) // 2
        samples = array.array("h", pcm[: len(pcm) // 2 * 2])
        peak = max(abs(min(samples)), max(samples)) if samples else 0
        clock["peak"] = max(clock["peak"], peak)
        if peak > 1500:  # someone is speaking
            clock["last_sound_ms"] = clock["samples"] // 16
        try:
            audio_q.put_nowait(pcm)
        except asyncio.QueueFull:
            pass

    def on_captions(raw: str) -> None:
        try:
            tracker.update(json.loads(raw), clock["samples"] // 16)
        except Exception:
            pass

    await page.expose_function("__mcAudio", on_audio)
    await page.expose_function("__mcCaptions", on_captions)
    await ctx.add_init_script(INJECT_JS)

    try:
        await _join(page, url, bot_name, signed_in, set_status, should_stop)
        await set_status("in_call", None)
        await _in_call(page, meeting_id, workspace_id, token, bot_name, audio_q, tracker, clock, should_stop, set_status)
        await set_status("done", None)
    except BotError as e:
        await _debug_shot(page, meeting_id)
        await set_status("failed", str(e))
    except Exception as e:  # surface every failure
        log.exception("bot crashed")
        await _debug_shot(page, meeting_id)
        await set_status("failed", f"{type(e).__name__}: {e}")
    finally:
        try:
            await _click_if_visible(page, r"^leave call$", 1000)
        except Exception:
            pass


def tracker_recent(tracker, clock, within_ms: int = 60_000) -> bool:
    """Someone spoke (captions changed) within the last minute."""
    return bool(tracker.items) and clock["samples"] // 16 - tracker.items[-1].end_ms < within_ms


async def _debug_shot(page, meeting_id) -> None:
    """Keep a screenshot of what the bot saw when something went wrong (data/bot-debug/)."""
    try:
        d = BACKEND / "data" / "bot-debug"
        d.mkdir(parents=True, exist_ok=True)
        await page.screenshot(path=str(d / f"{meeting_id}.png"))
        log.info("saved debug screenshot data/bot-debug/%s.png", meeting_id)
    except Exception:
        pass


JOIN_WAIT_S = 45
NOT_JOIN = re.compile(r"other ways|phone|companion|present|cast|details", re.I)
VISIBLE_BUTTONS_JS = """() => [...document.querySelectorAll('button, [role=button]')]
    .filter(e => e.getClientRects().length && !e.disabled && e.getAttribute('aria-disabled') !== 'true')
    .map(e => (e.getAttribute('aria-label') || e.innerText || '').replace(/\\s+/g, ' ').trim())
    .filter(Boolean)"""


def pick_join_button(labels: list[str]) -> tuple[str, bool] | None:
    """The button that gets the bot into the call, and whether it only asks the host to let it in.
    Meet's wording moves around ("Join now", "Join", "Ask to join", "Switch here"), so it matches
    by meaning rather than one exact label."""
    options = [label for label in labels if re.search(r"\bjoin\b|switch here", label, re.I)
               and not NOT_JOIN.search(label)]
    for label in options:
        if re.search(r"join now", label, re.I):
            return label, False
    for label in options:
        if re.search(r"ask to join", label, re.I):
            return label, True
    return (options[0], False) if options else None


async def _click_now(page, pattern: str) -> None:
    loc = page.get_by_role("button", name=re.compile(pattern, re.I)).first
    try:
        if await loc.is_visible():
            await loc.click(timeout=2000)
    except Exception:
        pass


def _blocked(s, signed_in: bool) -> BotError:
    if s.bot_headless:
        return BotError("Google blocked the bot because Chrome is running headless (“You can't join this "
                        "video call”). Set BOT_HEADLESS=false; in Docker the bot runs Chrome on a virtual display.")
    if signed_in:
        return BotError("Google wouldn't let the notetaker account into this call (“You can't join this "
                        "video call”). Check the link, and that the meeting allows people from outside "
                        "its organization.")
    return BotError("Google wouldn't let the bot in as an anonymous guest (“You can't join this video "
                    "call”). Sign the notetaker into its own Google account: set BOT_GUEST=false and run "
                    "`make bot-signin`.")


async def _press_join(page, bot_name: str, signed_in: bool) -> bool:
    """Waits for Meet's pre-join screen, then joins with camera and mic off. Returns True when the
    bot only asked to join and waits for the host. Meet can take a while to draw this screen on a
    small server, so every check runs again until a join button shows up."""
    s = get_settings()
    labels: list[str] = []
    deadline = time.monotonic() + JOIN_WAIT_S
    while time.monotonic() < deadline:
        if urlsplit(page.url).hostname == "accounts.google.com":
            if signed_in:
                raise BotError("Google sent the notetaker to its sign-in page: its sign-in has expired. An admin "
                               "connects it again in Settings → System check, then send the bot again.")
            raise BotError("This meeting only lets in people signed in to Google. Sign the notetaker into its "
                           "own Google account: set BOT_GUEST=false and run `make bot-signin`.")
        if await _text_visible(page, r"check your meeting code|invalid video call name|this meeting code"):
            raise BotError("This Meet link doesn't exist. Check the meeting code.")
        if await _text_visible(page, r"you can't join this video call|you can’t join this video call"):
            raise _blocked(s, signed_in)

        for pattern in (r"^got it$", r"^dismiss$", r"^close$", r"continue without microphone and camera"):
            await _click_now(page, pattern)

        name_box = page.get_by_role("textbox", name=re.compile(r"your name|what's your name|name", re.I)).first
        try:
            if await name_box.is_visible():
                if signed_in:
                    # A signed-in account never gets the name box: Google signed the session out.
                    raise BotError("The notetaker's Google sign-in has expired. An admin connects it "
                                   "again in Settings → System check, then send the bot again.")
                if not await name_box.input_value():
                    await name_box.fill(bot_name)
        except BotError:
            raise
        except Exception:
            pass

        try:
            labels = await page.evaluate(VISIBLE_BUTTONS_JS)
        except Exception:  # the page is navigating
            labels = []
        choice = pick_join_button(labels)
        if choice:
            # Camera and mic off before joining; the bot never speaks or shows video.
            await _click_now(page, r"turn off microphone")
            await _click_now(page, r"turn off camera")
            label, asked = choice
            try:
                await page.get_by_role("button", name=label, exact=True).first.click(timeout=5000)
                return asked
            except Exception:
                log.info("could not click %r yet", label)
        await page.wait_for_timeout(1000)

    heading = ""
    try:
        heading = (await page.evaluate(
            "() => (document.querySelector('h1, h2, [role=heading]')?.innerText || document.title || '').trim()"
        ))[:120]
    except Exception:
        pass
    log.info("no join button at %s; heading %r; buttons %s", page.url, heading, labels)
    seen = f"The page said “{heading}”" if heading else "The page had no heading"
    buttons = ", ".join(labels[:10]) or "none"
    raise BotError(f"Couldn't find the Join button after {JOIN_WAIT_S} s. {seen}; its buttons: {buttons}.")


async def _join(page, url: str, bot_name: str, signed_in: bool, set_status: StatusFn, should_stop: StopFn) -> None:
    s = get_settings()
    await set_status("joining", None)
    await page.goto(in_english(url), wait_until="domcontentloaded", timeout=60_000)
    await page.wait_for_timeout(4000)

    asked = await _press_join(page, bot_name, signed_in)

    if asked:
        await set_status("waiting_admission", None)
    asked_at = time.monotonic()
    deadline = time.monotonic() + s.bot_admit_timeout_s
    while time.monotonic() < deadline:
        if await _visible(page, r"^leave call$"):
            return
        if await _text_visible(page, r"denied your request|you can't join|you can’t join|removed you"):
            if time.monotonic() - asked_at < 15:
                # Too fast for a person: Google itself rejected the anonymous request.
                raise BotError("Google rejected the bot's request to join automatically (it often blocks "
                               "anonymous guests from automated browsers). Set BOT_GUEST=false, sign the bot into "
                               "its own Google account with `make bot-signin`, then send it again.")
            raise BotError("The host didn't let the bot in.")
        if await _text_visible(page, r"no one responded to your request"):
            raise BotError("Nobody admitted the bot in time.")
        if await should_stop():
            raise BotError("Cancelled before the bot was admitted.")
        await page.wait_for_timeout(1500)
    raise BotError("Nobody admitted the bot in time.")


async def _in_call(page, meeting_id, workspace_id, token, bot_name, audio_q, tracker, clock, should_stop, set_status):
    s = get_settings()
    await page.evaluate("window.__mc && window.__mc.start()")
    await page.wait_for_timeout(1500)

    # Captions give us the speaker names.
    if not await _click_if_visible(page, r"turn on captions", 3000):
        await page.keyboard.press("c")
    # Announce in the chat (best effort).
    try:
        if await _click_if_visible(page, r"chat with everyone|^chat$", 3000):
            box = page.get_by_role("textbox", name=re.compile(r"send a message|message", re.I)).first
            await box.fill(ANNOUNCEMENT.format(name=bot_name), timeout=3000)
            await box.press("Enter")
            await page.wait_for_timeout(800)
            await _click_if_visible(page, r"chat with everyone|^chat$|close", 1500)
    except Exception:
        log.info("could not post chat announcement")

    ws_url = f"{s.api_internal_url.replace('http', 'ws', 1)}/api/v1/workspaces/{workspace_id}/meetings/{meeting_id}/live?source=bot"
    headers = {"Authorization": f"Bearer {token}"}  # header, so the token never lands in access logs
    async with websockets.connect(ws_url, max_size=None, ping_interval=20, additional_headers=headers) as ws:
        first = json.loads(await ws.recv())
        if first.get("state") == "error":
            raise BotError(first.get("message") or "The server refused the live stream")

        async def pump():
            while True:
                await ws.send(await audio_q.get())

        async def drain():  # live preview messages from the server; not needed by the bot
            async for _ in ws:
                pass

        async def send_captions(recent: int | None = None):
            items = tracker.export()
            await ws.send(json.dumps({"type": "captions", "items": items[-recent:] if recent else items,
                                      "participants": tracker.speakers()}))

        async def push_captions():
            """The latest captions every few seconds, so the server can name the speaker of each live
            segment as it arrives (it only looks a few seconds around a segment). The full list is
            sent once at the end."""
            while True:
                await asyncio.sleep(CAPTIONS_EVERY_S)
                if tracker.items:
                    await send_captions(recent=40)

        sender = asyncio.create_task(pump())
        reader = asyncio.create_task(drain())
        captioner = asyncio.create_task(push_captions())
        started = time.monotonic()
        last_diag, shot_taken = started, False
        alone_since: float | None = None
        seen_others = False
        reason = "stopped"
        try:
            while True:
                await asyncio.sleep(2)
                if await should_stop():
                    reason = "removed by a team member"
                    break
                if not await _visible(page, r"^leave call$"):
                    await asyncio.sleep(3)
                    if not await _visible(page, r"^leave call$"):
                        reason = "the call ended or the bot was removed"
                        break
                if time.monotonic() - started > s.bot_max_hours * 3600:
                    reason = "maximum duration reached"
                    break
                counts = await page.evaluate("window.__mc ? window.__mc.participantCount() : {tiles: 0, badge: 0}")
                people = max(counts.get("tiles", 0), counts.get("badge", 0))
                solo_text = await _text_visible(page, r"you're the only one here|you’re the only one here")
                if people >= 2:
                    seen_others = True
                alone = solo_text or (people == 1) or (seen_others and people == 0 and not tracker_recent(tracker, clock))
                if time.monotonic() - last_diag > 20:
                    last_diag = time.monotonic()
                    d = await page.evaluate("window.__mc ? window.__mc.diag() : {}")
                    log.info("bot diag: audio_s=%d peak=%d people=%s (tiles=%s badge=%s) solo=%s captions=%d %s",
                             clock["samples"] // 16000, clock["peak"], people, counts.get("tiles"), counts.get("badge"),
                             solo_text, len(tracker.items), d)
                    clock["peak"] = 0
                    if not shot_taken:
                        shot_taken = True
                        await _debug_shot(page, f"{meeting_id}-incall")
                silent_ms = clock["samples"] // 16 - clock["last_sound_ms"]
                if silent_ms > s.bot_silence_timeout_s * 1000:
                    reason = f"nobody spoke for {s.bot_silence_timeout_s // 60} minutes"
                    break
                if alone:
                    alone_since = alone_since or time.monotonic()
                    limit = s.bot_alone_timeout_s if seen_others else s.bot_admit_timeout_s
                    if time.monotonic() - alone_since > limit:
                        reason = "everyone left"
                        break
                else:
                    alone_since = None
            log.info("bot leaving: %s", reason)
            await set_status("leaving", None)
            await _click_if_visible(page, r"^leave call$", 2000)
            while not audio_q.empty():
                await asyncio.sleep(0.2)
            captioner.cancel()
            await send_captions()
            await ws.send(json.dumps({"type": "stop"}))
            try:
                await asyncio.wait_for(reader, timeout=180)  # server closes after saving
            except asyncio.TimeoutError:
                pass
        finally:
            sender.cancel()
            reader.cancel()
            captioner.cancel()
