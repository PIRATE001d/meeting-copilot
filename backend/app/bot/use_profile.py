"""Copy an existing Chrome profile (already signed into the bot's Google account) into the bot's
own profile folder. Chrome refuses automation on its main profile folder, so the bot uses a copy.
Run with:  make bot-use-profile NAME="MohamedAiNoteTaker"   (re-run if Google signs the bot out)"""

import asyncio
import json
import shutil
import sys
import time
from pathlib import Path

from app.bot.browser import export_session, session_file
from app.core.config import BACKEND, get_settings

CHROME_DIR = Path.home() / "Library/Application Support/Google/Chrome"
SKIP = {"Cache", "Code Cache", "GPUCache", "DawnCache", "DawnGraphiteCache", "DawnWebGPUCache",
        "GrShaderCache", "ShaderCache", "Service Worker", "File System", "IndexedDB",
        "blob_storage", "optimization_guide_model_store", "Download Service"}


def find_profile(name: str) -> Path:
    info = json.loads((CHROME_DIR / "Local State").read_text())["profile"]["info_cache"]
    for folder, meta in info.items():
        if meta.get("name") == name:
            return CHROME_DIR / folder
    names = ", ".join(m.get("name", "?") for m in info.values())
    sys.exit(f'No Chrome profile named "{name}". Profiles: {names}')


def main(name: str) -> None:
    src = find_profile(name)
    dest_root = Path(get_settings().bot_profile_dir)
    dest_root = dest_root if dest_root.is_absolute() else BACKEND / dest_root
    if dest_root.exists():
        backup = dest_root.with_name(f"{dest_root.name}.bak-{int(time.time())}")
        dest_root.rename(backup)
        print(f"Previous bot profile moved to {backup.name}")
    dest_root.mkdir(parents=True)
    shutil.copytree(src, dest_root / "Default", ignore=lambda d, names: [n for n in names if n in SKIP],
                    symlinks=True, ignore_dangling_symlinks=True)
    for lock in ("SingletonLock", "SingletonCookie", "SingletonSocket", "LOCK"):
        (dest_root / "Default" / lock).unlink(missing_ok=True)
    # Chrome keeps profile/account metadata in the top-level Local State; keep only this profile.
    state = json.loads((CHROME_DIR / "Local State").read_text())
    meta = state["profile"]["info_cache"][src.name]
    state["profile"].update({"info_cache": {"Default": meta}, "last_used": "Default", "last_active_profiles": ["Default"]})
    (dest_root / "Local State").write_text(json.dumps(state))
    if not asyncio.run(export_session(dest_root, session_file())):
        sys.exit(f'Copied Chrome profile "{name}", but it holds no Google sign-in.')
    print(f'Copied Chrome profile "{name}" ({src.name}) → {dest_root}. The bot now joins as this account.')


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "MohamedAiNoteTaker")
