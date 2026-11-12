"""Meeting processing pipeline: ingest → transcribe → diarize/align → persist → extract.
Each stage writes its progress to the Meeting row so the UI can show it.

Live recordings whose live transcript was reliable (Recording.live_segments) skip transcribe and
diarize: those segments, already diarized by Deepgram, are the transcript."""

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
from app.providers.stt import get_batch_stt
from app.providers.stt.base import SttSegment, whisper_language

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
            captions = rec.captions or []
            call_names = rec.call_participants or []
            live_segments = rec.live_segments or []
            hotwords = ", ".join(dict.fromkeys([p.display_name for p in participants] + call_names)) or None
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

            if live_segments:
                rows = live_rows(live_segments)
            else:
                rows = await _transcribe(meeting_id, wav, language, hotwords)

        if captions:
            # The bot saw Meet's captions, which name each speaker: use them as speaker labels.
            await set_stage(meeting_id, "speakers", 0.5)
            rows = label_from_captions(rows, captions)
            await ensure_participants(meeting_id, [r[2] for r in rows if r[2]])
        await _persist_segments(meeting_id, rows, labels_are_names=bool(captions))
        await _after_transcript(meeting_id, run_extract)
    except Exception as e:  # surface every failure on the meeting
        log.exception("processing failed")
        await fail(meeting_id, f"{type(e).__name__}: {e}")


Row = tuple[int, int, str | None, str, str | None, float | None]


async def _transcribe(meeting_id: uuid.UUID, wav: Path, language: str | None, hotwords: str | None) -> list[Row]:
    """Batch STT + diarization of the normalized recording → (start_ms, end_ms, label, text, lang, conf)."""
    await set_stage(meeting_id, "transcribe", 0.0)
    loop = asyncio.get_running_loop()
    last = [0.0]

    def on_progress(p: float):
        if p - last[0] >= 0.05:
            last[0] = p
            asyncio.run_coroutine_threadsafe(set_stage(meeting_id, "transcribe", p), loop)

    stt = get_batch_stt()
    # Deepgram takes regional codes (ar-MA for Darija); whisper only the base code
    stt_language = language if stt.name == "deepgram" else whisper_language(language)
    segments = await asyncio.to_thread(stt.transcribe_file, wav, stt_language, on_progress, hotwords)

    await set_stage(meeting_id, "diarize", 0.0)
    # pyannote is the more accurate diarizer, so it wins when configured. Deepgram's own
    # speaker numbers are the fallback when it isn't (no HF_TOKEN).
    diarizer = await asyncio.to_thread(get_diarizer)
    aligned = None if diarizer.available else provider_speakers(segments)
    if aligned is None:
        turns = await asyncio.to_thread(diarizer.diarize, wav, None)
        aligned = audio.align(segments, turns)
    return [
        (int(sg.start * 1000), int(sg.end * 1000), label, sg.text, sg.language, sg.confidence)
        for sg, label in aligned
        if sg.text
    ]


def live_rows(live_segments: list[dict]) -> list[Row]:
    """Segments the live engine (Deepgram streaming) committed during the call → transcript rows.
    Deepgram's speaker numbers become SPEAKER_00, ... like batch diarization; Meet caption names
    (bot) replace them afterwards via label_from_captions."""
    rows: list[Row] = []
    for sg in sorted(live_segments, key=lambda s: s.get("start_ms", 0)):
        text = (sg.get("text") or "").strip()
        if not text:
            continue
        spk = sg.get("speaker")
        conf = sg.get("confidence")
        rows.append((int(sg["start_ms"]), int(sg.get("end_ms", sg["start_ms"])),
                     f"SPEAKER_{spk:02d}" if isinstance(spk, int) else None, text, None,
                     float(conf) if isinstance(conf, int | float) else None))
    return rows


def provider_speakers(segments: list[SttSegment]) -> list[tuple[SttSegment, str | None]] | None:
    """When the STT provider diarized (Deepgram), every segment has a speaker number: label it
    like pyannote does (SPEAKER_00, ...) so the rest of the pipeline is unchanged. Otherwise None."""
    if not segments or any(sg.speaker is None for sg in segments):
        return None
    return [(sg, f"SPEAKER_{sg.speaker:02d}") for sg in segments]


def label_from_captions(rows, captions: list[dict]):
    """rows: (start_ms, end_ms, label, text, lang, conf). Caption speaker wins when it matches;
    otherwise keep the diarization label (or unknown)."""
    from app.bot.captions import speaker_for_segment

    out = []
    for start, end, label, text, lang, conf in rows:
        name = speaker_for_segment(start, end, text, captions)
        out.append((start, end, name or label, text, lang, conf))
    return out


async def ensure_participants(meeting_id: uuid.UUID, names: list[str]) -> None:
    """Add people seen in the call as meeting participants, linked to workspace members when the
    name clearly matches one (e.g. caption "Mohamed Bencheikh" → member "Mohamed")."""
    from app.models import WorkspaceMember
    from app.pipeline.extract.assignees import Person, Roster

    async with db.sessionmaker()() as s:
        meeting = await s.get(Meeting, meeting_id)
        parts = list((await s.scalars(select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting_id))).all())
        members = (await s.scalars(select(WorkspaceMember).where(WorkspaceMember.workspace_id == meeting.workspace_id))).all()
        roster = Roster([Person(m.id, m.display_name, list(m.aliases or [])) for m in members])
        for name in dict.fromkeys(names):
            if name.startswith("SPEAKER_") or match_participant(name, parts):
                continue
            res = roster.resolve(name)
            linked = next((p for p in parts if res.member_id and p.member_id == res.member_id), None)
            if linked:
                if name not in linked.aliases:
                    linked.aliases = [*linked.aliases, name]  # the caption name now matches this participant
                continue
            p = MeetingParticipant(meeting_id=meeting_id, display_name=name, member_id=res.member_id, aliases=[])
            s.add(p)
            parts.append(p)
        await s.commit()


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
