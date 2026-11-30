import uuid
from datetime import date, timedelta

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.api.serialize import to_dict
from app.core.deps import SessionDep, Viewer
from app.models import (
    ITEM_MODELS,
    REVIEWABLE_MODELS,
    ActivityLog,
    Decision,
    Meeting,
    Speaker,
    MeetingParticipant,
    Task,
    TranscriptSegment,
    User,
)

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["search"])


@router.get("/search")
async def search(workspace_id: uuid.UUID, me: Viewer, session: SessionDep, q: str = Query(min_length=2, max_length=200)):
    tsq = func.plainto_tsquery("simple", q)
    seg_rows = (await session.execute(
        select(TranscriptSegment, Meeting.title, Meeting.scheduled_at, Meeting.created_at, MeetingParticipant.display_name,
               Speaker.label, func.ts_rank(TranscriptSegment.tsv, tsq).label("rank"))
        .join(Meeting, Meeting.id == TranscriptSegment.meeting_id)
        .outerjoin(Speaker, Speaker.id == TranscriptSegment.speaker_id)
        .outerjoin(MeetingParticipant, (MeetingParticipant.id == Speaker.participant_id) & Speaker.confirmed)
        .where(Meeting.workspace_id == workspace_id, TranscriptSegment.tsv.op("@@")(tsq))
        .order_by(func.ts_rank(TranscriptSegment.tsv, tsq).desc(), Meeting.created_at.desc())
        .limit(40)
    )).all()
    segments = [{
        "meeting_id": str(seg.meeting_id), "meeting_title": title, "meeting_date": (sched or created).isoformat(),
        "segment_id": str(seg.id), "ref": seg.ref, "start_ms": seg.start_ms, "text": seg.text,
        "speaker": pname or ("Unknown Speaker" if not label or label == "UNKNOWN" else label),
    } for seg, title, sched, created, pname, label, _ in seg_rows]

    like = f"%{q}%"
    items = []
    for typ, model in ITEM_MODELS.items():
        if typ == "summary":
            continue
        cols = [c for c in ("title", "text", "topic", "description", "detail", "summary") if hasattr(model, c)]
        cond = or_(*[getattr(model, c).ilike(like) for c in cols])
        rows = (await session.execute(
            select(model, Meeting.title).join(Meeting, Meeting.id == model.meeting_id)
            .where(Meeting.workspace_id == workspace_id, model.review_status != "rejected", cond)
            .order_by(model.created_at.desc()).limit(15)
        )).all()
        for obj, mtitle in rows:
            d = to_dict(obj)
            items.append({"type": typ, "id": d["id"], "meeting_id": d["meeting_id"], "meeting_title": mtitle,
                          "title": d.get("title") or d.get("text") or d.get("topic"), "status": d.get("status"),
                          "review_status": d["review_status"], "created_at": d["created_at"]})
    return {"segments": segments, "items": items}


@router.get("/overview")
async def overview(workspace_id: uuid.UUID, me: Viewer, session: SessionDep):
    recent = (await session.scalars(
        select(Meeting).where(Meeting.workspace_id == workspace_id).order_by(Meeting.created_at.desc()).limit(6)
    )).all()
    my_tasks = (await session.scalars(
        select(Task).where(Task.workspace_id == workspace_id, Task.assignee_member_id == me.id,
                           Task.publication == "published", Task.status != "done")
        .order_by(Task.due_date.asc().nulls_last(), Task.created_at).limit(10)
    )).all()
    today = date.today()
    upcoming = (await session.scalars(
        select(Task).where(Task.workspace_id == workspace_id, Task.publication == "published", Task.status != "done",
                           Task.due_date.is_not(None), Task.due_date <= today + timedelta(days=14))
        .order_by(Task.due_date).limit(10)
    )).all()
    pending_by_meeting: dict[str, int] = {}
    for model in REVIEWABLE_MODELS.values():
        rows = await session.execute(
            select(model.meeting_id, func.count()).join(Meeting, Meeting.id == model.meeting_id)
            .where(Meeting.workspace_id == workspace_id, model.review_status == "pending")
            .group_by(model.meeting_id)
        )
        for mid, n in rows.all():
            pending_by_meeting[str(mid)] = pending_by_meeting.get(str(mid), 0) + n
    decisions = (await session.execute(
        select(Decision, Meeting.title).join(Meeting, Meeting.id == Decision.meeting_id)
        .where(Meeting.workspace_id == workspace_id, Decision.review_status != "rejected")
        .order_by(Decision.created_at.desc()).limit(6)
    )).all()
    acts = (await session.execute(
        select(ActivityLog, User.name).outerjoin(User, User.id == ActivityLog.actor_user_id)
        .where(ActivityLog.workspace_id == workspace_id).order_by(ActivityLog.created_at.desc()).limit(12)
    )).all()
    titles = {str(m.id): m.title for m in recent}
    return {
        "recent_meetings": [to_dict(m) for m in recent],
        "my_tasks": [to_dict(t) for t in my_tasks],
        "upcoming_deadlines": [to_dict(t) for t in upcoming],
        "needs_review": [{"meeting_id": k, "pending": v, "title": titles.get(k)} for k, v in
                         sorted(pending_by_meeting.items(), key=lambda kv: -kv[1])],
        "recent_decisions": [{**to_dict(d), "meeting_title": t} for d, t in decisions],
        "activity": [{**to_dict(a), "actor_name": n} for a, n in acts],
    }
