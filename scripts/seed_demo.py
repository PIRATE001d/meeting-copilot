"""Seed a clean demo workspace for the README screenshots, through the running API.

Creates the user ahmed@demo.test ("Ahmed", random password: screenshots.py signs in with a minted token),
the "Acme Product" workspace with three teammates, and four meetings:
  - Mobile auth planning    samples/sample_meeting.wav (English), left pending review
  - Checkout & payments sync pasted transcript, items approved so tasks reach the board
  - Login sprint (Darija)    samples/darija_meeting.wav (ar-MA), left pending review
  - Weekly product sync      draft, for the capture screenshot

Needs `make dev` running. Usage (from backend/):
    uv run python ../scripts/seed_demo.py
    PYTHONPATH=. uv run python ../scripts/screenshots.py --email ahmed@demo.test --meeting "Mobile auth planning"
"""

import argparse
import secrets
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
EMAIL = "ahmed@demo.test"
TZ = "Africa/Casablanca"

PAYMENTS_TRANSCRIPT = """\
[00:00] Ahmed: Okay, quick sync on checkout and payments. Salma, where are we on the payment errors?
[00:07] Salma: I found the cause. The checkout page times out when the card needs 3D Secure, so the order is never confirmed.
[00:16] Ahmed: That's the bug customers reported. Salma, can you ship the fix by Wednesday?
[00:21] Salma: Yes, I'll have the fix ready by Wednesday.
[00:25] Youssef: The Stripe integration is almost done. I still need to add webhooks for refunds.
[00:31] Ahmed: Let's decide now: refunds go through Stripe webhooks, not the nightly job. That's final.
[00:38] Youssef: Agreed. I'll finish the refund webhooks by Friday.
[00:43] Mohamed: We should also add an alert when payment failures go above two percent.
[00:49] Ahmed: Good idea. Mohamed, please set up the payment failure alert this week. This is high priority.
[00:55] Mohamed: Sure, I'll do it.
[00:58] Ahmed: Someone also needs to update the checkout copy for the new pricing.
[01:03] Salma: Should we keep PayPal as a payment option?
[01:06] Ahmed: Open question. Let's ask the finance team before the next meeting.
"""


class Api(httpx.Client):
    """Refreshes the short-lived access cookie once when a request comes back 401."""

    def request(self, method, url, **kw):
        r = super().request(method, url, **kw)
        if r.status_code == 401 and not str(url).startswith("/auth/"):
            super().request("POST", "/auth/refresh").raise_for_status()
            r = super().request(method, url, **kw)
        return r


def wait_ready(c: httpx.Client, ws: str, mid: str, title: str, timeout_s: int) -> None:
    deadline = time.time() + timeout_s
    last = None
    while time.time() < deadline:
        st = c.get(f"/workspaces/{ws}/meetings/{mid}/status").json()
        now = (st["status"], st.get("processing_stage"))
        if now != last:
            print(f"  {title}: {now[0]} {now[1] or ''}", flush=True)
            last = now
        if st["status"] == "ready":
            return
        if st["status"] == "failed":
            sys.exit(f"{title} failed: {st.get('error')}")
        time.sleep(5)
    sys.exit(f"{title} did not finish in {timeout_s}s")


def approve_all(c: httpx.Client, ws: str, mid: str) -> int:
    items = c.get(f"/workspaces/{ws}/meetings/{mid}/items").json()
    refs = [{"type": i["type"], "id": i["id"]} for group in items.values() if isinstance(group, list)
            for i in group if isinstance(i, dict) and "type" in i and i.get("review_status") == "pending"]
    if refs:
        c.post(f"/workspaces/{ws}/items/bulk-review", json={"items": refs, "review_status": "approved"}).raise_for_status()
    return len(refs)


def main(api: str, timeout_s: int) -> None:
    c = Api(base_url=f"{api}/api/v1", timeout=120)
    r = c.post("/auth/register", json={"email": EMAIL, "name": "Ahmed", "password": secrets.token_urlsafe(24)})
    if r.status_code == 409:
        sys.exit(f"{EMAIL} already exists; delete it first to reseed.")
    r.raise_for_status()

    ws = c.post("/workspaces", json={"name": "Acme Product", "timezone": TZ}).json()["id"]
    members = {"Ahmed": c.get(f"/workspaces/{ws}/members").json()[0]["id"]}
    for name, email in [("Mohamed", "mohamed@demo.test"), ("Youssef", "youssef@demo.test"), ("Salma", "salma@demo.test")]:
        members[name] = c.post(f"/workspaces/{ws}/members", json={"display_name": name, "email": email}).json()["id"]

    def meeting(title: str, names: list[str], language: str | None, days_ago: float) -> str:
        when = (datetime.now(UTC) - timedelta(days=days_ago)).isoformat()
        body = {"title": title, "language_hint": language, "scheduled_at": when, "timezone": TZ,
                "participants": [{"display_name": n, "member_id": members[n]} for n in names]}
        r = c.post(f"/workspaces/{ws}/meetings", json=body)
        r.raise_for_status()
        return r.json()["id"]

    def upload(mid: str, wav: Path) -> None:
        with wav.open("rb") as f:
            c.post(f"/workspaces/{ws}/meetings/{mid}/recordings", files={"file": (wav.name, f, "audio/wav")}).raise_for_status()

    pay = meeting("Checkout & payments sync", ["Ahmed", "Salma", "Youssef", "Mohamed"], "en", 2)
    c.post(f"/workspaces/{ws}/meetings/{pay}/transcript-import", json={"text": PAYMENTS_TRANSCRIPT}).raise_for_status()
    darija = meeting("Login sprint (Darija)", ["Ahmed", "Mohamed", "Salma"], "ar-MA", 1)
    upload(darija, ROOT / "samples" / "darija_meeting.wav")
    auth = meeting("Mobile auth planning", ["Ahmed", "Mohamed", "Youssef"], "en", 0.1)
    upload(auth, ROOT / "samples" / "sample_meeting.wav")
    meeting("Weekly product sync", ["Ahmed", "Mohamed", "Youssef", "Salma"], None, -1)

    for mid, title in [(pay, "Checkout & payments sync"), (darija, "Login sprint (Darija)"), (auth, "Mobile auth planning")]:
        wait_ready(c, ws, mid, title, timeout_s)
    print(f"approved {approve_all(c, ws, pay)} items from Checkout & payments sync")
    print(f"done: sign in as {EMAIL} via screenshots.py")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:8010")
    ap.add_argument("--timeout", type=int, default=1800, help="seconds to wait for each meeting")
    a = ap.parse_args()
    main(a.api, a.timeout)
