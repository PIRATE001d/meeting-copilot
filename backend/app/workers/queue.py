"""Thin wrapper around arq so the API can enqueue jobs (and tests can swap in a fake)."""

from collections.abc import Awaitable, Callable

from arq import create_pool
from arq.connections import ArqRedis, RedisSettings

from app.core.config import get_settings

_pool: ArqRedis | None = None
Enqueue = Callable[..., Awaitable[None]]


def redis_settings() -> RedisSettings:
    return RedisSettings.from_dsn(get_settings().redis_url)


BOT_QUEUE = "mc:bots"
BOT_JOBS = {"run_bot", "connect_account"}


async def pool() -> ArqRedis:
    global _pool
    if _pool is None:
        _pool = await create_pool(redis_settings())
    return _pool


async def _arq_enqueue(job: str, *args) -> None:
    # The bot runs as long as the meeting, so it has its own queue and worker.
    await (await pool()).enqueue_job(job, *args, _queue_name=BOT_QUEUE if job in BOT_JOBS else None)


enqueue: Enqueue = _arq_enqueue


def set_enqueue(fn: Enqueue) -> None:
    global enqueue
    enqueue = fn


async def submit(job: str, *args) -> None:
    await enqueue(job, *args)
