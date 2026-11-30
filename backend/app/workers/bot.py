"""Worker for notetaker bots. Each job lasts as long as its meeting, so bots get their own queue.
Run with:  uv run arq app.workers.bot.BotWorkerSettings"""

import asyncio
import json
import logging
import uuid

from app.core import db
from app.core.config import get_settings
from app.models import BOT_ACTIVE, Meeting
from app.workers.queue import BOT_QUEUE, redis_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
# httpx logs every request URL at INFO, and the calendar's URL is a secret (app/bot/calendar.py).
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger(__name__)


def stop_key(meeting_id: str) -> str:
    return f"mc:bot:stop:{meeting_id}"


async def run_bot(ctx, meeting_id: str, workspace_id: str, url: str, bot_name: str, token: str):
    from app.bot.meet_bot import run_meet_bot

    redis = ctx["redis"]
    mid = uuid.UUID(meeting_id)

    async def set_status(status: str, error: str | None):
        log.info("bot %s → %s %s", meeting_id, status, error or "")
        async with db.sessionmaker()() as s:
            m = await s.get(Meeting, mid)
            if m is None:
                return
            m.bot_status, m.bot_error = status, error
            if status == "failed" and m.status == "draft":
                pass  # nothing recorded; the meeting stays a draft so it can be retried
            await s.commit()

    async def should_stop() -> bool:
        return bool(await redis.exists(stop_key(meeting_id)))

    await redis.delete(stop_key(meeting_id))
    await run_meet_bot(meeting_id=mid, workspace_id=uuid.UUID(workspace_id), url=url, bot_name=bot_name,
                       token=token, set_status=set_status, should_stop=should_stop)
    await redis.delete(stop_key(meeting_id))


async def connect_account(ctx):
    """The /connect-bot page: a sign-in window for the notetaker's Google account (app/bot/connect.py)."""
    from app.bot.connect import run_connect

    await run_connect(ctx["redis"])
    await publish_account_status_once(ctx["redis"])  # the System check shows the result at once


async def startup(ctx):
    """Bots don't survive a worker restart: mark any that were mid-call as failed."""
    from sqlalchemy import update

    from app.bot.connect import DONE_KEY, STATE_KEY

    # Nor does a sign-in window: left "open", the /connect-bot page would wait on it until it expired.
    await ctx["redis"].delete(STATE_KEY, DONE_KEY)
    async with db.sessionmaker()() as s:
        await s.execute(
            update(Meeting)
            .where(Meeting.bot_status.in_(BOT_ACTIVE))
            .values(bot_status="failed", bot_error="The bot worker restarted. Send the bot again.")
        )
        await s.commit()
    ctx["account_status_task"] = asyncio.create_task(publish_account_status(ctx["redis"]))
    from app.bot.auto_join import run_forever

    ctx["calendar_task"] = asyncio.create_task(run_forever(ctx["redis"]))


ACCOUNT_STATUS_KEY = "mc:bot:account"


async def publish_account_status_once(redis) -> None:
    from app.bot.browser import account_status

    await redis.set(ACCOUNT_STATUS_KEY, json.dumps(account_status()), ex=180)


async def publish_account_status(redis) -> None:
    """Every minute: whether the notetaker account is signed in, for Settings → System check."""
    while True:
        try:
            await publish_account_status_once(redis)
        except Exception:
            log.exception("could not publish the notetaker account status")
        await asyncio.sleep(60)


async def shutdown(ctx):
    from app.bot.browser import pool

    for name in ("account_status_task", "calendar_task"):
        if task := ctx.get(name):
            task.cancel()
    await pool.close()


class BotWorkerSettings:
    functions = [run_bot, connect_account]
    queue_name = BOT_QUEUE
    redis_settings = redis_settings()
    on_startup = startup
    on_shutdown = shutdown
    health_check_interval = 60  # heartbeat for Settings → System check
    max_jobs = get_settings().bot_max_concurrent
    job_timeout = int(get_settings().bot_max_hours * 3600) + 900
    max_tries = 1
