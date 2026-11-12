"""Opens the bot's Chrome profile in a normal Chrome window so you can sign it into its own
Google account. Google refuses sign-ins in automation-controlled browsers ("This browser or app
may not be secure"), so this starts plain Chrome without any automation attached.
Run with:  make bot-login   — sign in, then quit that Chrome window (Cmd+Q)."""

import shutil
import subprocess
import sys
from pathlib import Path

from app.core.config import BACKEND, get_settings

CHROME_PATHS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    shutil.which("google-chrome") or "",
    shutil.which("google-chrome-stable") or "",
]


def main() -> None:
    profile = Path(get_settings().bot_profile_dir)
    profile = profile if profile.is_absolute() else BACKEND / profile
    profile.mkdir(parents=True, exist_ok=True)
    chrome = next((p for p in CHROME_PATHS if p and Path(p).exists()), None)
    if not chrome:
        sys.exit("Google Chrome not found")
    print("Sign the bot into its Google account in the Chrome window, then quit that window (Cmd+Q).")
    subprocess.run([
        chrome, f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
        "https://accounts.google.com/",
    ])
    print("Saved. The bot will join meetings as this account.")


if __name__ == "__main__":
    main()
