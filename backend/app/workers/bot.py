"""Worker for notetaker bots. Each job lasts as long as its meeting, so bots get their own queue.
Run with:  uv run arq app.workers.bot.BotWorkerSettings"""

import asyncio
import json
import logging
import uuid

from app.core import db
from app.core.config import get_settings
from app.models import Meeting
from app.workers.queue import BOT_QUEUE, redis_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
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


async def startup(ctx):
    """Bots don't survive a worker restart: mark any that were mid-call as failed."""
    from sqlalchemy import update

    async with db.sessionmaker()() as s:
        await s.execute(
            update(Meeting)
            .where(Meeting.bot_status.in_(("queued", "launching", "joining", "waiting_admission", "in_call", "leaving")))
            .values(bot_status="failed", bot_error="The bot worker restarted. Send the bot again.")
        )
        await s.commit()
    ctx["account_status_task"] = asyncio.create_task(publish_account_status(ctx["redis"]))


ACCOUNT_STATUS_KEY = "mc:bot:account"


async def publish_account_status(redis) -> None:
    """Every minute: whether the notetaker account is signed in, for Settings → System check."""
    from app.bot.browser import account_status

    while True:
        try:
            await redis.set(ACCOUNT_STATUS_KEY, json.dumps(account_status()), ex=180)
        except Exception:
            log.exception("could not publish the notetaker account status")
        await asyncio.sleep(60)


async def shutdown(ctx):
    from app.bot.browser import pool

    task = ctx.get("account_status_task")
    if task:
        task.cancel()
    await pool.close()


class BotWorkerSettings:
    functions = [run_bot]
    queue_name = BOT_QUEUE
    redis_settings = redis_settings()
    on_startup = startup
    on_shutdown = shutdown
    health_check_interval = 60  # heartbeat for Settings → System check
    max_jobs = get_settings().bot_max_concurrent
    job_timeout = int(get_settings().bot_max_hours * 3600) + 900
    max_tries = 1
