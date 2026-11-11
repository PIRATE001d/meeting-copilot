import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import select

from app.models import Evidence, MeetingParticipant, Speaker, TranscriptSegment


def to_dict(obj) -> dict[str, Any]:
    out = {}
    for col in obj.__table__.columns:
        if col.key == "tsv":
            continue
        v = getattr(obj, col.key)
        if isinstance(v, uuid.UUID):
            v = str(v)
        elif isinstance(v, date | datetime):
            v = v.isoformat()
        out[col.key] = v
    return out


async def evidence_for(session, meeting_ids: list[uuid.UUID], item_ids: list[uuid.UUID] | None = None) -> dict[str, list[dict]]:
    """item_id -> [{segment_id, ref, quote, start_ms, end_ms, speaker, meeting_id}] sorted by time."""
    if not meeting_ids:
        return {}
    q = (
        select(Evidence, TranscriptSegment, Speaker, MeetingParticipant)
        .join(TranscriptSegment, TranscriptSegment.id == Evidence.segment_id)
        .outerjoin(Speaker, Speaker.id == TranscriptSegment.speaker_id)
        .outerjoin(MeetingParticipant, (MeetingParticipant.id == Speaker.participant_id) & Speaker.confirmed)
        .where(Evidence.meeting_id.in_(meeting_ids))
        .order_by(TranscriptSegment.idx)
    )
    if item_ids is not None:
        q = q.where(Evidence.item_id.in_(item_ids))
    out: dict[str, list[dict]] = {}
    for ev, seg, sp, part in (await session.execute(q)).all():
        speaker = part.display_name if part else ("Unknown Speaker" if not sp or sp.label == "UNKNOWN" else sp.label)
        out.setdefault(str(ev.item_id), []).append({
            "segment_id": str(seg.id), "ref": seg.ref, "quote": ev.quote, "text": seg.text,
            "start_ms": seg.start_ms, "end_ms": seg.end_ms, "speaker": speaker, "meeting_id": str(ev.meeting_id),
        })
    return out
