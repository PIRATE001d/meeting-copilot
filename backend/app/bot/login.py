"""Signs the notetaker into its own Google account, once, by hand.

Opens the bot's Chrome profile in a normal Chrome window with no automation attached (Google refuses
sign-ins in automation-controlled browsers). When you close the window, the signed-in session is
saved to `bot_auth_state`; every meeting starts from that file, so one account can be in several
meetings at once.

  make bot-signin   Docker: open http://localhost:6080/vnc.html, sign in, close the Chrome window.
  make bot-login    Running from source: a Chrome window opens on this machine.
  Settings → System check → Connect does the same from the web app (app/bot/connect.py).
"""

import asyncio
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from app.bot.browser import export_session, profile_dir, session_file

CHROME_PATHS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    shutil.which("google-chrome") or "",
    shutil.which("google-chrome-stable") or "",
]
VNC_DISPLAY = ":98"
VNC_PORT = 6080


def find_chrome() -> str | None:
    return next((p for p in CHROME_PATHS if p and Path(p).exists()), None)


def chrome_command(chrome: str, profile: Path) -> list[str]:
    args = [chrome, f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
            "--password-store=basic", "https://accounts.google.com/"]
    if getattr(os, "geteuid", lambda: -1)() == 0:
        args.insert(1, "--no-sandbox")  # Chrome won't start as root otherwise (containers)
    return args


def start_remote_screen() -> list[subprocess.Popen]:
    """A virtual screen (DISPLAY=VNC_DISPLAY) viewable from a browser (noVNC), for signing in
    inside a container."""
    Path(f"/tmp/.X{VNC_DISPLAY[1:]}-lock").unlink(missing_ok=True)  # left behind if a sign-in crashed
    procs = [subprocess.Popen(["Xvfb", VNC_DISPLAY, "-screen", "0", "1280x800x24", "-nolisten", "tcp"])]
    time.sleep(1)
    procs.append(subprocess.Popen(["x11vnc", "-display", VNC_DISPLAY, "-nopw", "-localhost", "-forever",
                                   "-shared", "-quiet", "-rfbport", "5900"]))
    time.sleep(1)
    procs.append(subprocess.Popen(["websockify", "--web", "/usr/share/novnc", str(VNC_PORT), "localhost:5900"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    return procs


def main(remote: bool) -> None:
    profile = profile_dir()
    profile.mkdir(parents=True, exist_ok=True)
    chrome = find_chrome()
    if not chrome:
        sys.exit("Google Chrome not found")

    helpers = start_remote_screen() if remote else []
    if remote:
        os.environ["DISPLAY"] = VNC_DISPLAY
        print(f"Open http://localhost:{VNC_PORT}/vnc.html and press Connect.")
    print("Sign the notetaker into its Google account in the Chrome window, then quit Chrome to save it")
    print("(menu ⋮ → Exit, or Ctrl+Shift+Q: the remote screen has no window buttons).")
    try:
        subprocess.run(chrome_command(chrome, profile), check=False)  # closing the window is the normal exit
    finally:
        for p in helpers:
            p.terminate()

    if not asyncio.run(export_session(profile, session_file())):
        sys.exit("No Google sign-in found in that window. Run this again and sign in before closing it.")
    print(f"Saved the notetaker's Google session ({session_file().name}). The bot joins meetings as this account.")


if __name__ == "__main__":
    main(remote="--remote" in sys.argv)
