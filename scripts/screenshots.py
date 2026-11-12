"""Capture the README screenshots from a local dev instance.

Run from backend/ while `make dev` is up:

    uv run python ../scripts/screenshots.py --email you@example.test

It signs in as that existing local user by minting a short-lived access token with
the app's own JWT secret (nothing is printed or saved), then saves 2x PNGs to
docs/screenshots/. Only use it against your own local database.
"""

import argparse
import asyncio
import json
from pathlib import Path

from playwright.async_api import Page, async_playwright
from sqlalchemy import select

from app.core import db
from app.core.deps import ACCESS_COOKIE
from app.core.security import create_access_token
from app.models.identity import User

OUT = Path(__file__).resolve().parent.parent / "docs" / "screenshots"


async def user_id(email: str):
    async with db.sessionmaker()() as s:
        u = (await s.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if not u:
            raise SystemExit(f"No local user with email {email}")
        return u.id


async def settle(page: Page, ms: int = 900) -> None:
    await page.wait_for_load_state("networkidle")
    await page.evaluate("document.fonts.ready")
    await page.wait_for_timeout(ms)


async def main(base: str, email: str, theme: str, meeting: str | None = None) -> None:
    token = create_access_token(await user_id(email), minutes=15)
    OUT.mkdir(parents=True, exist_ok=True)
    host = base.split("://", 1)[1].split("/")[0].split(":")[0]

    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2, color_scheme=theme)
        await ctx.add_cookies([{"name": ACCESS_COOKIE, "value": token, "domain": host, "path": "/", "httpOnly": True}])
        await ctx.add_init_script(
            "const k = 'mc-app'; const v = JSON.parse(localStorage.getItem(k) || '{\"state\":{}}');"
            f"v.state = {{ ...v.state, theme: {json.dumps(theme)} }}; localStorage.setItem(k, JSON.stringify(v));"
        )
        page = await ctx.new_page()

        await page.goto(f"{base}/")
        await settle(page)
        ws = await page.evaluate("JSON.parse(localStorage.getItem('mc-app')).state.workspaceId")
        meetings = await (await page.request.get(f"{base}/api/v1/workspaces/{ws}/meetings")).json()
        ready_ones = [m for m in meetings if m["status"] == "ready" and (not meeting or m["title"] == meeting)]
        if not ready_ones:
            raise SystemExit(f"No ready meeting{f' titled {meeting!r}' if meeting else ''}")
        ready = max(ready_ones, key=lambda m: (m["task_count"], m["pending_review"]))
        draft = next((m for m in meetings if m["status"] == "draft"), None)

        async def shot(name: str, url: str, *, scroll_to: str | None = None, height: int | None = None) -> None:
            await page.goto(f"{base}{url}")
            await settle(page)
            if scroll_to:
                await page.locator(scroll_to).first.scroll_into_view_if_needed()
                await page.evaluate("document.querySelector('main').scrollBy(0, -16)")
                await page.wait_for_timeout(400)
            clip = {"x": 0, "y": 0, "width": 1440, "height": height} if height else None
            await page.screenshot(path=OUT / f"{name}.png", clip=clip)
            print("saved", name)

        await shot("overview", "/")
        await shot("report", f"/meetings/{ready['id']}")
        await shot("review-tasks", f"/meetings/{ready['id']}", scroll_to="#s8")
        await shot("transcript", f"/meetings/{ready['id']}?tab=transcript")
        await shot("search", "/knowledge?q=authentication")
        await shot("board", "/tasks", height=560)
        if draft:
            # Show the capture options under a readable title without touching the stored meeting.
            async def retitle(route):
                resp = await route.fetch()
                body = await resp.json()
                body["title"] = "Weekly product sync"
                await route.fulfill(response=resp, json=body)
            await page.route(f"**/api/v1/workspaces/{ws}/meetings/{draft['id']}", retitle)
            await shot("capture", f"/meetings/{draft['id']}")
        await shot("signin", "/login")
        await browser.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("--base", default="http://localhost:5180")
    ap.add_argument("--theme", choices=["light", "dark"], default="light")
    ap.add_argument("--meeting", help="title of the ready meeting to use for the report shots (default: most tasks)")
    a = ap.parse_args()
    asyncio.run(main(a.base, a.email, a.theme, a.meeting))
