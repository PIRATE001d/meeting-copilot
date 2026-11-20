"""The /connect-bot page: sign the notetaker into Google from the web app.

An admin opening the page queues `connect_account` on the bot worker, which opens the same plain
Chrome window as `make bot-login` (app/bot/login.py). Where the worker has a virtual display
(Linux, the Docker bot), that window runs on its own Xvfb screen served by x11vnc, and the page
shows it through the API (app/api/system.py proxies the VNC connection, admins only). Natively on
macOS there's no virtual display, so the window opens on the worker's own screen instead.

When the window closes, or the admin clicks Done, the session is saved exactly as login.py saves it.
Progress lives in Redis under STATE_KEY: starting → open → saved | failed.
"""

import asyncio
import json
import logging
import os
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

from app.bot.browser import export_session, profile_dir, session_file
from app.bot.login import chrome_command, find_chrome

log = logging.getLogger(__name__)

STATE_KEY = "mc:bot:connect"
DONE_KEY = "mc:bot:connect:done"  # set by the Done button: close the window and save
OPEN_FOR_S = 15 * 60  # the window closes on its own after this
BUSY = ("starting", "open")
SCREEN_DISPLAY = ":98"  # meetings use :99
SCREEN_PORT = 5900


def has_virtual_screen() -> bool:
    return bool(shutil.which("Xvfb") and shutil.which("x11vnc"))


async def set_state(redis, state: str, *, error: str | None = None, screen: dict | None = None,
                    ttl: int = 600) -> None:
    """`screen` (host, port, password) is how the API reaches the VNC server; only admins get it."""
    await redis.set(STATE_KEY, json.dumps({"state": state, "error": error, "screen": screen}), ex=ttl)


def _start_screen(password: str) -> list[subprocess.Popen]:
    Path(f"/tmp/.X{SCREEN_DISPLAY[1:]}-lock").unlink(missing_ok=True)  # left behind if a sign-in crashed
    procs = [subprocess.Popen(["Xvfb", SCREEN_DISPLAY, "-screen", "0", "1280x800x24", "-nolisten", "tcp"])]
    time.sleep(1)
    # The password goes through a file x11vnc deletes once read ("rm:"), so it never shows in `ps`.
    fd, path = tempfile.mkstemp(prefix="vnc-")
    with os.fdopen(fd, "w") as f:
        f.write(password + "\n")
    procs.append(subprocess.Popen(["x11vnc", "-display", SCREEN_DISPLAY, "-passwdfile", f"rm:{path}",
                                   "-forever", "-shared", "-quiet", "-rfbport", str(SCREEN_PORT)],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    time.sleep(1)
    return procs


def _own_address() -> str:
    """Where the API container reaches this worker (its address on the Docker network)."""
    return socket.gethostbyname(socket.gethostname())


async def _wait_for_close(redis, proc: asyncio.subprocess.Process) -> None:
    deadline = time.monotonic() + OPEN_FOR_S
    while proc.returncode is None:
        if time.monotonic() > deadline or await redis.exists(DONE_KEY):
            proc.terminate()  # Chrome exits cleanly on SIGTERM and writes its cookies first
            try:
                await asyncio.wait_for(proc.wait(), 20)
            except TimeoutError:
                proc.kill()
                await proc.wait()
            return
        try:
            await asyncio.wait_for(proc.wait(), 1)
        except TimeoutError:
            pass


async def run_connect(redis) -> None:
    chrome = find_chrome()
    if not chrome:
        await set_state(redis, "failed", error="Google Chrome isn't installed where the bot worker runs.")
        return
    profile = profile_dir()
    profile.mkdir(parents=True, exist_ok=True)
    await redis.delete(DONE_KEY)
    helpers: list[subprocess.Popen] = []
    try:
        env, screen = None, None
        if has_virtual_screen():
            # VNC passwords are at most 8 characters; this one lives only as long as the window.
            password = secrets.token_urlsafe(6)[:8]
            helpers = await asyncio.to_thread(_start_screen, password)
            env = {**os.environ, "DISPLAY": SCREEN_DISPLAY}
            screen = {"host": _own_address(), "port": SCREEN_PORT, "password": password}
        proc = await asyncio.create_subprocess_exec(*chrome_command(chrome, profile), env=env,
                                                    stdout=asyncio.subprocess.DEVNULL,
                                                    stderr=asyncio.subprocess.DEVNULL)
        await set_state(redis, "open", screen=screen, ttl=OPEN_FOR_S + 120)
        await _wait_for_close(redis, proc)
    except Exception:
        log.exception("could not open the notetaker sign-in window")
        await set_state(redis, "failed", error="Couldn't open Chrome for the sign-in. See the bot worker's log.")
        return
    finally:
        for p in helpers:
            p.terminate()
        await redis.delete(DONE_KEY)

    try:
        saved = await export_session(profile, session_file())
    except Exception:
        log.exception("could not save the notetaker session")
        await set_state(redis, "failed", error="Couldn't save the sign-in. See the bot worker's log.")
        return
    if saved:
        await set_state(redis, "saved")
    else:
        await set_state(redis, "failed", error="No Google sign-in was found in that window. Start again "
                                               "and sign in before clicking Done.")
