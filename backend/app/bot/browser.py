"""One Chrome per bot worker, shared by every meeting the worker runs.

Each meeting gets its own browser context (separate cookies, storage and permissions), so an extra
meeting costs a tab's worth of memory instead of a whole Chrome. In signed-in mode every context
starts from the notetaker account's saved session (`bot_auth_state`), which also lets one account
sit in several meetings at once: a Chrome profile folder can only be opened by one browser at a time,
a saved session can be loaded by any number of contexts.
"""

import asyncio
import json
import logging
import os
from pathlib import Path

from app.core.config import BACKEND, get_settings

log = logging.getLogger(__name__)

CHROME_ARGS = [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--disable-blink-features=AutomationControlled",
    # Nothing a notetaker needs: keep the shared browser lean.
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-sync",
    "--no-first-run",
    "--lang=en-US",  # the join step matches Meet's English button labels
]
VIEWPORT = {"width": 1280, "height": 800}


class NotSignedIn(Exception):
    """Signed-in mode is on but no saved notetaker session exists."""


def _resolve(path: str) -> Path:
    p = Path(path)
    return p if p.is_absolute() else BACKEND / p


def session_file() -> Path:
    return _resolve(get_settings().bot_auth_state)


def profile_dir() -> Path:
    return _resolve(get_settings().bot_profile_dir)


def account_status() -> dict:
    """What the System check shows about the notetaker's Google account. Read by the bot worker,
    which alone mounts the session, and published to Redis for the API (never the session itself)."""
    s = get_settings()
    if s.bot_guest:
        return {"mode": "guest", "signed_in": False, "email": None, "saved_at": None}
    path = session_file()
    signed_in, saved_at = False, None
    if path.exists():
        saved_at = path.stat().st_mtime
        try:
            signed_in = _signed_in(json.loads(path.read_text()))
        except (OSError, ValueError):
            signed_in = False
    email = None
    try:
        info = json.loads((profile_dir() / "Local State").read_text())["profile"]["info_cache"]
        email = next((p.get("user_name") for p in info.values() if p.get("user_name")), None)
    except (OSError, ValueError, KeyError):
        pass
    return {"mode": "account", "signed_in": signed_in, "email": email, "saved_at": saved_at}


def meeting_session() -> Path | None:
    """The saved Google session each meeting starts from, or None to join as an anonymous guest."""
    if get_settings().bot_guest:
        return None
    path = session_file()
    if not path.exists():
        raise NotSignedIn(
            "The notetaker isn't signed in to Google yet. An admin connects it once in Settings → "
            "System check, then send the bot again."
        )
    return path


def _signed_in(state: dict) -> bool:
    """Google's account cookie is present (other google.com cookies exist when signed out too)."""
    return any(c["name"] in ("SID", "__Secure-1PSID") and c["domain"].endswith("google.com")
               for c in state.get("cookies", []))


def save_session(state: dict, out: Path) -> bool:
    """Writes a signed-in session atomically and readable by its owner only. A signed-out state is
    not written, so the last good session is kept."""
    if not _signed_in(state):
        return False
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(state, f)
    os.replace(tmp, out)  # a meeting starting now reads the old file or the new one, never half of one
    return True


async def refresh_session(ctx) -> None:
    """Google rotates its sign-in cookies while the bot is in a call; keep the newest ones, so
    later meetings don't start from a stale copy and get signed out."""
    try:
        save_session(await ctx.storage_state(), session_file())
    except Exception:
        log.info("could not save the refreshed notetaker session")


async def export_session(profile: Path, out: Path) -> bool:
    """Saves the cookies of a signed-in Chrome profile as the notetaker's session file.
    Returns False (and writes nothing) when the profile isn't signed in to Google."""
    from playwright.async_api import async_playwright

    async with async_playwright() as p:
        # The real macOS keychain, so a profile copied from your own Chrome can decrypt its cookies.
        ctx = await p.chromium.launch_persistent_context(str(profile), channel="chrome", headless=True,
                                                         ignore_default_args=["--use-mock-keychain"])
        state = await ctx.storage_state()
        await ctx.close()
    return save_session(state, out)


class BrowserPool:
    """Starts Chrome on first use and again if it crashes; contexts are created per meeting."""

    def __init__(self) -> None:
        self._playwright = None
        self._browser = None
        self._lock = asyncio.Lock()

    async def _get_browser(self):
        async with self._lock:
            if self._browser is None or not self._browser.is_connected():
                from playwright.async_api import async_playwright

                if self._playwright is None:
                    self._playwright = await async_playwright().start()
                log.info("starting the shared Chrome")
                self._browser = await self._playwright.chromium.launch(
                    channel="chrome", headless=get_settings().bot_headless, args=CHROME_ARGS,
                    ignore_default_args=["--enable-automation"],
                )
            return self._browser

    async def new_context(self, session: Path | None):
        browser = await self._get_browser()
        return await browser.new_context(
            storage_state=str(session) if session else None, viewport=VIEWPORT,
            permissions=["microphone", "camera"], locale="en-US",
        )

    async def close(self) -> None:
        async with self._lock:
            if self._browser is not None:
                await self._browser.close()
                self._browser = None
            if self._playwright is not None:
                await self._playwright.stop()
                self._playwright = None


pool = BrowserPool()
