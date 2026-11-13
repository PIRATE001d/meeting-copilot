import tempfile
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.core import activity
from app.core.config import get_settings
from app.core.deps import Member, SessionDep, Viewer
from app.models import (
    ITEM_MODELS,
    Meeting,
    MeetingParticipant,
    Project,
    Recording,
    Speaker,
    Task,
    TranscriptSegment,
    Workspace,
    WorkspaceMember,
)
from app.pipeline.transcript_import import parse_transcript
from app.providers.storage import get_storage
from app.schemas.meeting import (
    MeetingIn,
    MeetingListItem,
    MeetingOut,
    MeetingPatch,
    ParticipantIn,
    ParticipantOut,
    SegmentOut,
    SegmentPatch,
    SpeakerOut,
    SpeakerPatch,
    StatusOut,
    TranscriptImportIn,
    TranscriptOut,
)
from app.workers import queue

router = APIRouter(prefix="/workspaces/{workspace_id}/meetings", tags=["meetings"])

ALLOWED_PREFIXES = ("audio/", "video/")
ALLOWED_EXT = {".mp3", ".wav", ".m4a", ".mp4", ".webm", ".ogg", ".oga", ".flac", ".aac", ".mov", ".mkv", ".opus"}


async def get_meeting(session, workspace_id: uuid.UUID, meeting_id: uuid.UUID, with_participants=False) -> Meeting:
    q = select(Meeting).where(Meeting.id == meeting_id, Meeting.workspace_id == workspace_id)
    if with_participants:
        q = q.options(selectinload(Meeting.participants))
    m = await session.scalar(q)
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    return m


async def _set_participants(session, meeting: Meeting, workspace_id, items: list[ParticipantIn]) -> None:
    member_ids = {p.member_id for p in items if p.member_id}
    if member_ids:
        found = set(
            (await session.scalars(
                select(WorkspaceMember.id).where(
                    WorkspaceMember.id.in_(member_ids), WorkspaceMember.workspace_id == workspace_id
                )
            )).all()
        )
        if found != member_ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown workspace member in participants")
    existing = {p.id: p for p in (await session.scalars(
        select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting.id)
    )).all()}
    keep: set[uuid.UUID] = set()
    for item in items:
        aliases = [a.strip() for a in item.aliases if a.strip()]
        if item.id and item.id in existing:
            p = existing[item.id]
            p.display_name, p.member_id, p.aliases = item.display_name.strip(), item.member_id, aliases
            keep.add(p.id)
        else:
            session.add(MeetingParticipant(
                meeting_id=meeting.id, display_name=item.display_name.strip(), member_id=item.member_id,
                aliases=aliases,
            ))
    for pid, p in existing.items():
        if pid not in keep:
            await session.delete(p)


async def _check_project(session, workspace_id, project_id):
    if project_id:
        p = await session.get(Project, project_id)
        if p is None or p.workspace_id != workspace_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown project")


@router.get("", response_model=list[MeetingListItem])
async def list_meetings(workspace_id: uuid.UUID, me: Viewer, session: SessionDep, project_id: uuid.UUID | None = None):
    q = select(Meeting).where(Meeting.workspace_id == workspace_id)
    if project_id:
        q = q.where(Meeting.project_id == project_id)
    meetings = (await session.scalars(q.order_by(Meeting.created_at.desc()).limit(200))).all()
    ids = [m.id for m in meetings]
    task_counts = dict((await session.execute(
        select(Task.meeting_id, func.count()).where(Task.meeting_id.in_(ids)).group_by(Task.meeting_id)
    )).all()) if ids else {}
    pending: dict[uuid.UUID, int] = {}
    if ids:
        for model in ITEM_MODELS.values():
            rows = await session.execute(
                select(model.meeting_id, func.count())
                .where(model.meeting_id.in_(ids), model.review_status == "pending")
                .group_by(model.meeting_id)
            )
            for mid, n in rows.all():
                pending[mid] = pending.get(mid, 0) + n
    out = []
    for m in meetings:
        item = MeetingListItem.model_validate(m)
        item.task_count = task_counts.get(m.id, 0)
        item.pending_review = pending.get(m.id, 0)
        out.append(item)
    return out


@router.post("", response_model=MeetingOut, status_code=201)
async def create_meeting(workspace_id: uuid.UUID, body: MeetingIn, me: Member, session: SessionDep):
    await _check_project(session, workspace_id, body.project_id)
    ws = await session.get(Workspace, workspace_id)
    m = Meeting(
        workspace_id=workspace_id, project_id=body.project_id, created_by=me.user_id, title=body.title.strip(),
        scheduled_at=body.scheduled_at, timezone=body.timezone or ws.timezone, language_hint=body.language_hint,
    )
    session.add(m)
    await session.flush()
    await _set_participants(session, m, workspace_id, body.participants)
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="meeting",
                 entity_id=m.id, action="created")
    await session.commit()
    return await get_meeting(session, workspace_id, m.id, with_participants=True)


@router.get("/{meeting_id}", response_model=MeetingOut)
async def read_meeting(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Viewer, session: SessionDep):
    return await get_meeting(session, workspace_id, meeting_id, with_participants=True)


@router.patch("/{meeting_id}", response_model=MeetingOut)
async def update_meeting(
    workspace_id: uuid.UUID, meeting_id: uuid.UUID, body: MeetingPatch, me: Member, session: SessionDep
):
    m = await get_meeting(session, workspace_id, meeting_id)
    changes = body.model_dump(exclude_unset=True)
    if "project_id" in changes:
        await _check_project(session, workspace_id, changes["project_id"])
    activity.diff_and_apply(m, changes)
    await session.commit()
    session.expire_all()
    return await get_meeting(session, workspace_id, meeting_id, with_participants=True)


@router.delete("/{meeting_id}", status_code=204)
async def delete_meeting(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Member, session: SessionDep):
    m = await get_meeting(session, workspace_id, meeting_id)
    await session.delete(m)
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="meeting",
                 entity_id=meeting_id, action="deleted")
    await session.commit()
    await get_storage().delete_prefix(f"meetings/{meeting_id}")


@router.put("/{meeting_id}/participants", response_model=list[ParticipantOut])
async def put_participants(
    workspace_id: uuid.UUID, meeting_id: uuid.UUID, body: list[ParticipantIn], me: Member, session: SessionDep
):
    m = await get_meeting(session, workspace_id, meeting_id)
    await _set_participants(session, m, workspace_id, body)
    await session.commit()
    return (await session.scalars(
        select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting_id)
    )).all()


def _ensure_idle(m: Meeting):
    if m.status in ("processing", "recording"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Meeting is already being processed")


@router.post("/{meeting_id}/recordings", response_model=StatusOut, status_code=202)
async def upload_recording(
    workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Member, session: SessionDep,
    file: UploadFile = File(...),
):
    m = await get_meeting(session, workspace_id, meeting_id)
    _ensure_idle(m)
    ext = Path(file.filename or "").suffix.lower()
    if not ((file.content_type or "").startswith(ALLOWED_PREFIXES) or ext in ALLOWED_EXT):
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Upload an audio or video file")
    limit = get_settings().max_upload_mb * 1024 * 1024
    rec_id = uuid.uuid4()
    key = f"meetings/{meeting_id}/{rec_id}_original{ext or '.bin'}"
    size = 0
    with tempfile.NamedTemporaryFile(delete=True) as tmp:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "File too large")
            tmp.write(chunk)
        tmp.flush()
        if size == 0:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Empty file")
        await get_storage().put_file(key, Path(tmp.name))
    session.add(Recording(
        id=rec_id, meeting_id=meeting_id, original_key=key, filename=file.filename or "recording",
        mime=file.content_type or "application/octet-stream", size_bytes=size, source="upload",
    ))
    m.status, m.processing_stage, m.processing_progress, m.error = "processing", "queued", 0.0, None
    m.started_at = m.started_at or datetime.now(UTC)
    await session.commit()
    await queue.submit("process_recording", str(meeting_id), str(rec_id), True)
    return StatusOut(status=m.status, processing_stage=m.processing_stage, processing_progress=0.0, error=None)


@router.post("/{meeting_id}/transcript-import", response_model=StatusOut, status_code=202)
async def import_transcript(
    workspace_id: uuid.UUID, meeting_id: uuid.UUID, body: TranscriptImportIn, me: Member, session: SessionDep
):
    m = await get_meeting(session, workspace_id, meeting_id)
    _ensure_idle(m)
    segments = parse_transcript(body.text)
    if not segments:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No transcript lines found")
    m.status, m.processing_stage, m.processing_progress, m.error = "processing", "queued", 0.0, None
    await session.commit()
    await queue.submit("process_transcript", str(meeting_id), [s.__dict__ for s in segments])
    return StatusOut(status=m.status, processing_stage=m.processing_stage, processing_progress=0.0, error=None)


@router.get("/{meeting_id}/status", response_model=StatusOut)
async def meeting_status(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Viewer, session: SessionDep):
    m = await get_meeting(session, workspace_id, meeting_id)
    return StatusOut(status=m.status, processing_stage=m.processing_stage,
                     processing_progress=m.processing_progress, error=m.error)


@router.post("/{meeting_id}/extract", response_model=StatusOut, status_code=202)
async def rerun_extraction(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Member, session: SessionDep):
    m = await get_meeting(session, workspace_id, meeting_id)
    _ensure_idle(m)
    n = await session.scalar(select(func.count()).where(TranscriptSegment.meeting_id == meeting_id))
    if not n:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Meeting has no transcript yet")
    m.status, m.processing_stage, m.processing_progress, m.error = "processing", "queued", 0.0, None
    await session.commit()
    await queue.submit("run_extraction", str(meeting_id))
    return StatusOut(status=m.status, processing_stage=m.processing_stage, processing_progress=0.0, error=None)


# ---------- transcript ----------


@router.get("/{meeting_id}/transcript", response_model=TranscriptOut)
async def get_transcript(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Viewer, session: SessionDep):
    await get_meeting(session, workspace_id, meeting_id)
    speakers = (await session.scalars(
        select(Speaker).where(Speaker.meeting_id == meeting_id).order_by(Speaker.label)
    )).all()
    segments = (await session.scalars(
        select(TranscriptSegment).where(TranscriptSegment.meeting_id == meeting_id).order_by(TranscriptSegment.idx)
    )).all()
    has_audio = bool(await session.scalar(
        select(func.count()).where(Recording.meeting_id == meeting_id, Recording.normalized_key.is_not(None))
    ))
    return TranscriptOut(
        speakers=[SpeakerOut.model_validate(s) for s in speakers],
        segments=[SegmentOut.model_validate(s) for s in segments],
        has_audio=has_audio,
    )


@router.patch("/{meeting_id}/speakers/{speaker_id}", response_model=SpeakerOut)
async def update_speaker(
    workspace_id: uuid.UUID, meeting_id: uuid.UUID, speaker_id: uuid.UUID, body: SpeakerPatch,
    me: Member, session: SessionDep,
):
    await get_meeting(session, workspace_id, meeting_id)
    sp = await session.get(Speaker, speaker_id)
    if sp is None or sp.meeting_id != meeting_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Speaker not found")
    pid = sp.suggested_participant_id if body.accept_suggestion else body.participant_id
    if pid:
        p = await session.get(MeetingParticipant, pid)
        if p is None or p.meeting_id != meeting_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown participant")
    sp.participant_id, sp.confirmed = pid, pid is not None
    await session.commit()
    return sp


@router.patch("/{meeting_id}/segments/{segment_id}", response_model=SegmentOut)
async def update_segment(
    workspace_id: uuid.UUID, meeting_id: uuid.UUID, segment_id: uuid.UUID, body: SegmentPatch,
    me: Member, session: SessionDep,
):
    await get_meeting(session, workspace_id, meeting_id)
    seg = await session.get(TranscriptSegment, segment_id)
    if seg is None or seg.meeting_id != meeting_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Segment not found")
    seg.text, seg.edited = body.text.strip(), True
    await session.commit()
    await session.refresh(seg)
    return seg


@router.get("/{meeting_id}/audio")
async def get_audio(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Viewer, session: SessionDep):
    await get_meeting(session, workspace_id, meeting_id)
    rec = await session.scalar(
        select(Recording).where(Recording.meeting_id == meeting_id, Recording.normalized_key.is_not(None))
        .order_by(Recording.created_at.desc())
    )
    if rec is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No audio for this meeting")
    path = get_storage().local_path(rec.normalized_key)
    if path is None or not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Audio not available")
    return FileResponse(path, media_type="audio/wav")


# ---------- notetaker bot ----------

BOT_ACTIVE = ("queued", "launching", "joining", "waiting_admission", "in_call", "leaving")


class BotIn(BaseModel):
    meet_url: str = Field(min_length=10, max_length=500)
    bot_name: str | None = Field(default=None, max_length=60)


class BotOut(BaseModel):
    meet_url: str | None
    bot_name: str | None
    bot_status: str | None
    bot_error: str | None
    status: str


@router.post("/{meeting_id}/bot", response_model=BotOut, status_code=202)
async def send_bot(workspace_id: uuid.UUID, meeting_id: uuid.UUID, body: BotIn, me: Member, session: SessionDep):
    from app.bot.meet_bot import normalize_meet_url
    from app.core.security import create_access_token

    m = await get_meeting(session, workspace_id, meeting_id)
    if m.bot_status in BOT_ACTIVE:
        raise HTTPException(status.HTTP_409_CONFLICT, "A notetaker is already working on this meeting")
    _ensure_idle(m)
    try:
        url = normalize_meet_url(body.meet_url)
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    s = get_settings()
    ws = await session.get(Workspace, workspace_id)
    m.meet_url, m.bot_name = url, (body.bot_name or ws.bot_name or s.bot_default_name).strip()
    m.bot_status, m.bot_error = "queued", None
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="meeting",
                 entity_id=m.id, action="bot_sent", diff={"meet_url": {"from": None, "to": url}})
    await session.commit()
    # The bot streams as the user who sent it; the token lives as long as the longest meeting.
    token = create_access_token(me.user_id, minutes=int(s.bot_max_hours * 60) + 30)
    await queue.submit("run_bot", str(meeting_id), str(workspace_id), url, m.bot_name, token)
    return BotOut(meet_url=m.meet_url, bot_name=m.bot_name, bot_status=m.bot_status, bot_error=None, status=m.status)


@router.delete("/{meeting_id}/bot", response_model=BotOut)
async def remove_bot(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Member, session: SessionDep):
    from app.workers.bot import stop_key

    m = await get_meeting(session, workspace_id, meeting_id)
    if m.bot_status not in BOT_ACTIVE:
        raise HTTPException(status.HTTP_409_CONFLICT, "No notetaker is active on this meeting")
    await (await queue.pool()).set(stop_key(str(meeting_id)), "1", ex=6 * 3600)
    if m.bot_status == "queued":
        m.bot_status = "failed"
        m.bot_error = "Cancelled"
    else:
        m.bot_status = "leaving"
    await session.commit()
    return BotOut(meet_url=m.meet_url, bot_name=m.bot_name, bot_status=m.bot_status, bot_error=m.bot_error, status=m.status)
