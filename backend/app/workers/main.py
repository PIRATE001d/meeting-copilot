"""arq worker. Run with:  uv run arq app.workers.main.WorkerSettings"""

import logging
import uuid

from app.pipeline import process
from app.pipeline.transcript_import import ImportedSegment
from app.workers.queue import redis_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


async def process_recording(ctx, meeting_id: str, recording_id: str, run_extract: bool = True):
    await process.process_recording(uuid.UUID(meeting_id), uuid.UUID(recording_id), run_extract)


async def process_transcript(ctx, meeting_id: str, segments: list[dict]):
    await process.process_imported_transcript(uuid.UUID(meeting_id), [ImportedSegment(**s) for s in segments])


async def run_extraction(ctx, meeting_id: str):
    from app.pipeline.extract.runner import run_extraction as run

    await run(uuid.UUID(meeting_id))


class WorkerSettings:
    functions = [process_recording, process_transcript, run_extraction]
    redis_settings = redis_settings()
    max_jobs = 1  # Whisper is CPU-heavy and free LLM tiers are rate limited
    job_timeout = 4 * 3600
    max_tries = 1
