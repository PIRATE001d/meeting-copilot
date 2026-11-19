"""Settings → System check: is everything the notetaker needs working, before a meeting needs it?

Each check returns ok | warning | error with a plain sentence and, when something is wrong, what to
do about it. Provider checks call each provider's cheapest authenticated endpoint; keys are only
ever sent to their own provider and never returned. Results are cached for a minute.
"""

import asyncio
import json
import time
import uuid
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, WebSocket
from redis.asyncio import Redis
from sqlalchemy import select, text

from app.bot.connect import BUSY as CONNECT_BUSY
from app.bot.connect import DONE_KEY as CONNECT_DONE_KEY
from app.bot.connect import STATE_KEY as CONNECT_STATE_KEY
from app.core import db
from app.core.config import get_settings
from app.core.deps import ACCESS_COOKIE, Admin, SessionDep
from app.core.security import decode_access_token
from app.models import ROLE_RANK, WorkspaceMember
from app.workers.queue import submit

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["system"])

CACHE_S = 60
TIMEOUT = httpx.Timeout(6.0)
PIPELINE_HEARTBEAT = "arq:queue:health-check"  # arq's default queue
BOT_HEARTBEAT = "mc:bots:health-check"
ACCOUNT_STATUS_KEY = "mc:bot:account"  # written by the bot worker (app/workers/bot.py)

_cache: dict[str, Any] = {"at": 0.0, "wall": 0.0, "checks": None}


def _check(key: str, label: str, status: str, detail: str, fix: str | None = None) -> dict:
    return {"key": key, "label": label, "status": status, "detail": detail, "fix": fix}


async def check_database(session) -> dict:
    try:
        await session.execute(text("SELECT 1"))
        return _check("database", "Database", "ok", "Connected.")
    except Exception as e:
        return _check("database", "Database", "error", f"Can't reach Postgres ({type(e).__name__}).",
                      "Start it: docker compose up -d postgres")


async def check_workers(redis: Redis) -> list[dict]:
    out = []
    for key, label, beat, fix in (
        ("pipeline_worker", "Processing worker", PIPELINE_HEARTBEAT,
         "Start it: docker compose --profile app up -d worker"),
        ("bot_worker", "Notetaker bot worker", BOT_HEARTBEAT, "Start it: docker compose --profile app up -d bot"),
    ):
        alive = bool(await redis.exists(beat))
        out.append(_check(key, label, "ok" if alive else "error",
                          "Running." if alive else "Not running: no heartbeat in the last minute.",
                          None if alive else fix))
    return out


async def check_notetaker_account(redis: Redis) -> dict:
    label = "Notetaker Google account"
    raw = await redis.get(ACCOUNT_STATUS_KEY)
    if raw is None:
        return _check("notetaker_account", label, "error", "Unknown: the bot worker hasn't reported in.",
                      "Start the bot worker, then check again.")
    st = json.loads(raw)
    if st.get("mode") == "guest":
        return _check("notetaker_account", label, "warning",
                      "The bot joins as an anonymous guest, which Google often refuses.",
                      "Set BOT_GUEST=false, then sign the notetaker in with Connect.")
    if not st.get("signed_in"):
        return _check("notetaker_account", label, "error", "Not signed in, so the bot can't join meetings.",
                      "Click Connect and sign in to the notetaker's Google account.")
    who = st.get("email") or "the notetaker account"
    return _check("notetaker_account", label, "ok", f"Signed in as {who}.")


async def check_calendar(redis: Redis) -> dict:
    from app.bot.auto_join import STATUS_KEY

    label = "Calendar auto-join"
    raw = await redis.get(STATUS_KEY)
    if raw is None:
        return _check("calendar", label, "error", "The bot worker hasn't read the calendar yet.",
                      "Start the bot worker, then check again.")
    st = json.loads(raw)
    if not st.get("ok"):
        return _check("calendar", label, "error", st.get("error") or "Couldn't read the calendar.",
                      "Fix BOT_CALENDAR_ICS_URL in .env and recreate the bot container.")
    return _check("calendar", label, "ok", f"Reading the notetaker's calendar: {st.get('events', 0)} upcoming event(s).")


async def _provider_get(client: httpx.AsyncClient, url: str, headers: dict) -> tuple[str, str]:
    """('ok' | 'invalid' | 'unreachable', detail) for a key check request."""
    try:
        r = await client.get(url, headers=headers)
    except httpx.HTTPError as e:
        return "unreachable", type(e).__name__
    if r.status_code in (401, 403):
        return "invalid", str(r.status_code)
    if r.status_code >= 400:
        return "unreachable", f"HTTP {r.status_code}"
    return "ok", ""


async def check_stt_key(client: httpx.AsyncClient, provider: str) -> dict:
    s = get_settings()
    label = {"assemblyai": "AssemblyAI key", "deepgram": "Deepgram key"}[provider]
    key = s.assemblyai_api_key if provider == "assemblyai" else s.deepgram_api_key
    env = f"{provider.upper()}_API_KEY"
    if not key:
        return _check(f"{provider}_key", label, "error", "Not set.", f"Add {env} to .env and recreate the containers.")
    if provider == "assemblyai":
        result, why = await _provider_get(client, "https://api.assemblyai.com/v2/transcript?limit=1",
                                          {"authorization": key})
    else:
        result, why = await _provider_get(client, "https://api.deepgram.com/v1/projects",
                                          {"Authorization": f"Token {key}"})
    if result == "invalid":
        return _check(f"{provider}_key", label, "error", "Rejected: the key is wrong or revoked.",
                      f"Replace {env} in .env with a working key.")
    if result == "unreachable":
        return _check(f"{provider}_key", label, "warning", f"Couldn't reach {label.split()[0]} ({why}).",
                      "Check the server's internet connection, then check again.")
    return _check(f"{provider}_key", label, "ok", "Valid.")


NAMES = {"assemblyai": "AssemblyAI", "deepgram": "Deepgram", "whisper": "Local Whisper"}


def check_stt_engines() -> list[dict]:
    s = get_settings()
    has = {"assemblyai": bool(s.assemblyai_api_key), "deepgram": bool(s.deepgram_api_key)}
    out = []
    live = s.live_stt
    if live == "whisper":
        out.append(_check("live_stt", "Live transcription", "warning",
                          "Local Whisper: words appear in bursts, several seconds late.",
                          "For word-by-word live text set LIVE_STT=assemblyai or deepgram with its key."))
    elif not has.get(live):
        out.append(_check("live_stt", "Live transcription", "error",
                          f"Set to {live}, but its key is missing, so it falls back to slow local Whisper.",
                          f"Add {live.upper()}_API_KEY to .env."))
    else:
        out.append(_check("live_stt", "Live transcription", "ok", f"{NAMES.get(live, live)}, word by word."))
    batch = s.batch_stt
    if batch != "whisper" and not has.get(batch):
        out.append(_check("batch_stt", "Recording transcription", "error",
                          f"Set to {batch}, but its key is missing.", f"Add {batch.upper()}_API_KEY to .env."))
    else:
        out.append(_check("batch_stt", "Recording transcription", "ok",
                          f"{NAMES.get(batch, batch)}."))
    return out


async def check_openrouter(client: httpx.AsyncClient) -> list[dict]:
    s = get_settings()
    base = s.openrouter_base_url.rstrip("/")
    if not s.openrouter_api_key:
        return [_check("openrouter_key", "OpenRouter key", "error", "Not set, so no AI report can be made.",
                       "Add OPENROUTER_API_KEY to .env.")]
    result, why = await _provider_get(client, f"{base}/key", {"Authorization": f"Bearer {s.openrouter_api_key}"})
    if result == "invalid":
        return [_check("openrouter_key", "OpenRouter key", "error", "Rejected: the key is wrong or revoked.",
                       "Replace OPENROUTER_API_KEY in .env.")]
    if result == "unreachable":
        return [_check("openrouter_key", "OpenRouter key", "warning", f"Couldn't reach OpenRouter ({why}).",
                       "Check the server's internet connection, then check again.")]
    out = [_check("openrouter_key", "OpenRouter key", "ok", "Valid.")]

    wanted = [m.strip() for m in [s.openrouter_model or "", *(s.openrouter_fallback_models or "").split(",")] if m.strip()]
    if not s.openrouter_model:
        out.append(_check("openrouter_models", "AI models", "warning",
                          "No OPENROUTER_MODEL set: OpenRouter uses your account's default model.",
                          "Pick one from openrouter.ai/models and set OPENROUTER_MODEL in .env."))
        return out
    try:
        r = await client.get(f"{base}/models")
        r.raise_for_status()
        available = {m["id"] for m in r.json().get("data", [])}
    except (httpx.HTTPError, ValueError, KeyError) as e:
        out.append(_check("openrouter_models", "AI models", "warning",
                          f"Couldn't load OpenRouter's model list ({type(e).__name__}).", None))
        return out
    missing = [m for m in wanted if m not in available]
    if missing:
        out.append(_check("openrouter_models", "AI models", "error",
                          f"Not available on OpenRouter: {', '.join(missing)}.",
                          "Fix OPENROUTER_MODEL / OPENROUTER_FALLBACK_MODELS (ids from openrouter.ai/models)."))
    else:
        out.append(_check("openrouter_models", "AI models", "ok", ", ".join(wanted) + "."))
    return out


async def run_checks(session) -> list[dict]:
    s = get_settings()
    redis = Redis.from_url(s.redis_url)
    try:
        try:
            await redis.ping()
            redis_ok = True
        except Exception as e:
            redis_ok = False
            redis_err = type(e).__name__
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            stt_providers = sorted({p for p in (s.live_stt, s.batch_stt) if p in ("assemblyai", "deepgram")})
            tasks = [check_openrouter(client), *(check_stt_key(client, p) for p in stt_providers)]
            if redis_ok:
                tasks += [check_workers(redis), check_notetaker_account(redis)]
                if s.bot_calendar_ics_url:
                    tasks.append(check_calendar(redis))
            results = await asyncio.gather(*tasks)
        checks = [await check_database(session)]
        checks.append(_check("redis", "Job queue (Redis)", "ok", "Connected.") if redis_ok else
                      _check("redis", "Job queue (Redis)", "error", f"Can't reach Redis ({redis_err}).",
                             "Start it: docker compose up -d redis"))
        for r in results:
            checks.extend(r if isinstance(r, list) else [r])
        checks.extend(check_stt_engines())
        return checks
    finally:
        await redis.aclose()


@router.get("/system-status")
async def system_status(me: Admin, session: SessionDep, refresh: bool = False):
    """Admins only: the state of the services and keys the notetaker depends on."""
    if refresh or _cache["checks"] is None or time.monotonic() - _cache["at"] > CACHE_S:
        _cache["checks"] = await run_checks(session)
        _cache["at"], _cache["wall"] = time.monotonic(), time.time()
    return {"checked_at": _cache["wall"], "checks": _cache["checks"]}


async def _raw_connect_state(redis: Redis) -> dict:
    raw = await redis.get(CONNECT_STATE_KEY)
    return json.loads(raw) if raw else {"state": "idle", "error": None, "screen": None}


def _public(state: dict) -> dict:
    """What the /connect-bot page gets: the screen's password (it's admins only) but not its address."""
    screen = state.get("screen")
    mode = "screen" if screen else "window" if state["state"] == "open" else None
    return {"state": state["state"], "error": state.get("error"), "mode": mode,
            "password": screen["password"] if screen else None}


@router.get("/notetaker/connect")
async def connect_status(me: Admin):
    """Admins only: progress of signing the notetaker into Google (app/bot/connect.py)."""
    redis = Redis.from_url(get_settings().redis_url)
    try:
        return _public(await _raw_connect_state(redis))
    finally:
        await redis.aclose()


@router.post("/notetaker/connect")
async def connect_start(me: Admin):
    """Admins only: open a sign-in window for the notetaker's Google account on the bot worker."""
    redis = Redis.from_url(get_settings().redis_url)
    try:
        state = await _raw_connect_state(redis)
        if state["state"] in CONNECT_BUSY:
            return _public(state)  # one window at a time; opening the page again shows the same one
        if not await redis.exists(BOT_HEARTBEAT):
            raise HTTPException(409, "The notetaker bot worker isn't running. Start it, then try again.")
        state = {"state": "starting", "error": None, "screen": None}
        # Expires if the worker never picks the job up, so a later try can start again.
        await redis.set(CONNECT_STATE_KEY, json.dumps(state), ex=120)
        await submit("connect_account")
        return _public(state)
    finally:
        await redis.aclose()


@router.post("/notetaker/connect/done", status_code=204)
async def connect_done(me: Admin):
    """Admins only: the admin has signed in; close the window and save the session."""
    redis = Redis.from_url(get_settings().redis_url)
    try:
        await redis.set(CONNECT_DONE_KEY, "1", ex=60)
    finally:
        await redis.aclose()


async def _ws_is_admin(ws: WebSocket, workspace_id: uuid.UUID) -> bool:
    token = ws.cookies.get(ACCESS_COOKIE)  # SameSite=Lax: other sites can't open this with it
    user_id = decode_access_token(token) if token else None
    if not user_id:
        return False
    async with db.sessionmaker()() as s:
        role = await s.scalar(select(WorkspaceMember.role).where(
            WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id))
    return role is not None and ROLE_RANK[role] >= ROLE_RANK["admin"]


@router.websocket("/notetaker/connect/screen")
async def connect_screen(ws: WebSocket, workspace_id: uuid.UUID):
    """Admins only: the sign-in window's screen. Relays the page's VNC client to the x11vnc server on
    the bot worker, which also asks for the window's own password, while the window is open."""
    if not await _ws_is_admin(ws, workspace_id):
        await ws.close(code=4403)
        return
    redis = Redis.from_url(get_settings().redis_url)
    try:
        state = await _raw_connect_state(redis)
    finally:
        await redis.aclose()
    screen = state.get("screen")
    if state["state"] != "open" or not screen:
        await ws.close(code=4404)
        return
    try:
        reader, writer = await asyncio.open_connection(screen["host"], screen["port"])
    except OSError:
        await ws.close(code=1011)
        return
    await ws.accept(subprotocol="binary" if "binary" in ws.scope.get("subprotocols", []) else None)

    async def page_to_screen():
        while (msg := await ws.receive())["type"] != "websocket.disconnect":
            writer.write(msg.get("bytes") or (msg.get("text") or "").encode())
            await writer.drain()

    async def screen_to_page():
        while chunk := await reader.read(65536):
            await ws.send_bytes(chunk)

    tasks = [asyncio.create_task(page_to_screen()), asyncio.create_task(screen_to_page())]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for t in tasks:
            t.cancel()
        writer.close()
        try:
            await ws.close()
        except RuntimeError:
            pass  # the page already closed it
