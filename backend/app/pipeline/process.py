"""Meeting processing pipeline: ingest → transcribe → diarize/align → persist → extract.
Each stage writes its progress to the Meeting row so the UI can show it."""

import asyncio
import logging
import tempfile
import uuid
from pathlib import Path

from sqlalchemy import delete, select

from app.core import db
from app.models import Meeting, MeetingParticipant, Recording, Speaker, TranscriptSegment
from app.pipeline import audio
from app.pipeline.transcript_import import ImportedSegment
from app.providers.diarization import get_diarizer
from app.providers.storage import get_storage
from app.providers.stt.faster_whisper import get_stt

log = logging.getLogger(__name__)


async def set_stage(meeting_id: uuid.UUID, stage: str, progress: float = 0.0, **fields) -> None:
    async with db.sessionmaker()() as s:
        m = await s.get(Meeting, meeting_id)
        if m is None:
            return
        m.processing_stage = stage
        m.processing_progress = progress
        for k, v in fields.items():
            setattr(m, k, v)
        await s.commit()


async def fail(meeting_id: uuid.UUID, error: str) -> None:
    log.error("Meeting %s failed: %s", meeting_id, error)
    await set_stage(meeting_id, "failed", 0.0, status="failed", error=error[:2000])


def match_participant(name: str, participants: list[MeetingParticipant]) -> MeetingParticipant | None:
    """Exact (case-insensitive) match on display name or alias. Ambiguous → None."""
    key = name.strip().lower()
    hits = [
        p for p in participants
        if p.display_name.lower() == key or key in (a.lower() for a in p.aliases)
    ]
    return hits[0] if len(hits) == 1 else None


async def _persist_segments(
    meeting_id: uuid.UUID, items: list[tuple[int, int, str | None, str, str | None, float | None]],
    labels_are_names: bool,
) -> None:
    """items: (start_ms, end_ms, speaker_label, text, language, confidence)."""
    async with db.sessionmaker()() as s:
        await s.execute(delete(TranscriptSegment).where(TranscriptSegment.meeting_id == meeting_id))
        await s.execute(delete(Speaker).where(Speaker.meeting_id == meeting_id))
        participants = (
            await s.scalars(select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting_id))
        ).all()
        speakers: dict[str, Speaker] = {}
        for idx, (start, end, label, text, lang, conf) in enumerate(items):
            key = label or "UNKNOWN"
            sp = speakers.get(key)
            if sp is None:
                sp = Speaker(meeting_id=meeting_id, label=key)
                if labels_are_names and label:
                    p = match_participant(label, participants)
                    if p:  # the transcript itself names the speaker; no guessing involved
                        sp.participant_id, sp.confirmed = p.id, True
                s.add(sp)
                await s.flush()
                speakers[key] = sp
            s.add(
                TranscriptSegment(
                    meeting_id=meeting_id, idx=idx, speaker_id=sp.id, start_ms=start, end_ms=end,
                    text=text, language=lang, confidence=conf,
                )
            )
        await s.commit()


async def process_recording(meeting_id: uuid.UUID, recording_id: uuid.UUID, run_extract: bool = True) -> None:
    storage = get_storage()
    try:
        async with db.sessionmaker()() as s:
            rec = await s.get(Recording, recording_id)
            meeting = await s.get(Meeting, meeting_id)
            if rec is None or meeting is None:
                return
            language = meeting.language_hint
            participants = (
                await s.scalars(select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting_id))
            ).all()
            hotwords = ", ".join(p.display_name for p in participants) or None
            original_key = rec.original_key

        await set_stage(meeting_id, "ingest", 0.0, status="processing", error=None)
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            src = storage.local_path(original_key)
            if src is None:
                src = tmpdir / "original"
                await storage.get_to_path(original_key, src)
            wav = tmpdir / "audio.wav"
            duration = await audio.normalize_to_wav(src, wav)
            norm_key = f"meetings/{meeting_id}/{recording_id}.wav"
            await storage.put_file(norm_key, wav)
            async with db.sessionmaker()() as s:
                rec = await s.get(Recording, recording_id)
                rec.normalized_key, rec.duration_s = norm_key, duration
                m = await s.get(Meeting, meeting_id)
                m.duration_s = duration
                await s.commit()

            await set_stage(meeting_id, "transcribe", 0.0)
            loop = asyncio.get_running_loop()
            last = [0.0]

            def on_progress(p: float):
                if p - last[0] >= 0.05:
                    last[0] = p
                    asyncio.run_coroutine_threadsafe(set_stage(meeting_id, "transcribe", p), loop)

            stt = get_stt()
            segments = await asyncio.to_thread(stt.transcribe_file, wav, language, on_progress, hotwords)

            await set_stage(meeting_id, "diarize", 0.0)
            diarizer = await asyncio.to_thread(get_diarizer)
            turns = await asyncio.to_thread(diarizer.diarize, wav, None)
            aligned = audio.align(segments, turns)

        await _persist_segments(
            meeting_id,
            [
                (int(sg.start * 1000), int(sg.end * 1000), label, sg.text, sg.language, sg.confidence)
                for sg, label in aligned
                if sg.text
            ],
            labels_are_names=False,
        )
        await _after_transcript(meeting_id, run_extract)
    except Exception as e:  # surface every failure on the meeting
        log.exception("processing failed")
        await fail(meeting_id, f"{type(e).__name__}: {e}")


async def process_imported_transcript(meeting_id: uuid.UUID, segments: list[ImportedSegment]) -> None:
    try:
        await set_stage(meeting_id, "transcribe", 1.0, status="processing", error=None)
        await _persist_segments(
            meeting_id,
            [(sg.start_ms, sg.end_ms, sg.speaker, sg.text, None, None) for sg in segments],
            labels_are_names=True,
        )
        async with db.sessionmaker()() as s:
            m = await s.get(Meeting, meeting_id)
            if segments:
                m.duration_s = segments[-1].end_ms / 1000
            await s.commit()
        await _after_transcript(meeting_id, True)
    except Exception as e:
        log.exception("transcript import failed")
        await fail(meeting_id, f"{type(e).__name__}: {e}")


async def _after_transcript(meeting_id: uuid.UUID, run_extract: bool) -> None:
    if not run_extract:
        await set_stage(meeting_id, "done", 1.0, status="ready")
        return
    from app.pipeline.extract.runner import run_extraction  # avoid import cycle

    await run_extraction(meeting_id)
