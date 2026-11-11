"""Runs extraction for a meeting and persists results as pending-review records."""

import logging
import uuid
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from rapidfuzz import fuzz
from sqlalchemy import delete, select

from app.core import db
from app.core.config import get_settings
from app.models import (
    ITEM_MODELS,
    Decision,
    Evidence,
    ExtractionRun,
    Feature,
    Idea,
    Issue,
    KeyPoint,
    Meeting,
    MeetingParticipant,
    MeetingSummary,
    Project,
    Question,
    Speaker,
    Task,
    TranscriptSegment,
    WorkspaceMember,
)
from app.pipeline.extract import prompts
from app.pipeline.extract.assignees import Person, Roster
from app.pipeline.extract.chunker import Line
from app.pipeline.extract.extractor import Candidate, MeetingContext, extract
from app.pipeline.extract.validate import normalize
from app.providers.llm.base import LLMProvider

log = logging.getLogger(__name__)

_llm_factory = None


def set_llm_factory(fn) -> None:
    """Tests inject a fake LLM here."""
    global _llm_factory
    _llm_factory = fn


def _llm() -> LLMProvider:
    if _llm_factory:
        return _llm_factory()
    from app.providers.llm.openrouter import get_llm

    return get_llm()


async def load_inputs(s, meeting: Meeting):
    participants = (await s.scalars(
        select(MeetingParticipant).where(MeetingParticipant.meeting_id == meeting.id)
    )).all()
    members = (await s.scalars(
        select(WorkspaceMember).where(WorkspaceMember.workspace_id == meeting.workspace_id)
    )).all()
    speakers = {sp.id: sp for sp in (await s.scalars(select(Speaker).where(Speaker.meeting_id == meeting.id))).all()}
    part_by_id = {p.id: p for p in participants}
    segments = (await s.scalars(
        select(TranscriptSegment).where(TranscriptSegment.meeting_id == meeting.id).order_by(TranscriptSegment.idx)
    )).all()

    # Roster: workspace members, enriched with aliases from meeting participants linked to them,
    # plus participants who are not workspace members (guests).
    people: dict[str, Person] = {
        str(m.id): Person(m.id, m.display_name, list(m.aliases or [])) for m in members
    }
    for p in participants:
        if p.member_id and str(p.member_id) in people:
            person = people[str(p.member_id)]
            for n in [p.display_name, *(p.aliases or [])]:
                if n and n not in person.names():
                    person.aliases.append(n)
        else:
            people[f"p:{p.id}"] = Person(None, p.display_name, list(p.aliases or []))
    roster = Roster(list(people.values()))

    lines: list[Line] = []
    for seg in segments:
        sp = speakers.get(seg.speaker_id)
        name, identified = "Unknown Speaker", False
        if sp is not None:
            if sp.participant_id and sp.confirmed and sp.participant_id in part_by_id:
                name, identified = part_by_id[sp.participant_id].display_name, True
            elif sp.label != "UNKNOWN":
                name = sp.label
        lines.append(Line(seg.ref, seg.start_ms, name, identified, seg.text))
    seg_by_ref = {seg.ref: seg for seg in segments}
    return participants, members, speakers, roster, lines, seg_by_ref


def _meeting_local_dt(m: Meeting) -> datetime:
    dt = m.scheduled_at or m.started_at or m.created_at or datetime.now(UTC)
    try:
        return dt.astimezone(ZoneInfo(m.timezone))
    except Exception:
        return dt


FIELD_MAP = {
    "decision": (Decision, ["title", "detail", "reasoning", "finality", "people"]),
    "idea": (Idea, ["title", "description", "suggested_by", "rationale", "status"]),
    "issue": (Issue, ["title", "description", "kind", "severity", "owner", "suggested_solution", "status"]),
    "question": (Question, ["text", "asked_by", "answer", "answered_by", "answered", "follow_up"]),
    "key_point": (KeyPoint, ["topic", "summary", "category"]),
}


def _build_record(c: Candidate, meeting: Meeting, run_id: uuid.UUID):
    common = dict(
        meeting_id=meeting.id, run_id=run_id, review_status="pending", confidence=round(c.confidence, 2),
        needs_review=c.needs_review, review_reasons=c.reasons, ai_generated=True,
    )
    d = c.data
    if c.type == "feature":
        return Feature(
            **common, title=d["title"], description=d.get("description", ""), purpose=d.get("purpose", ""),
            problem=d.get("problem", ""), expected_behavior=d.get("expected_behavior", ""),
            functional_reqs=d.get("functional_requirements", []),
            nonfunctional_reqs=d.get("nonfunctional_requirements", []),
            technical_notes=d.get("technical_notes", ""), dependencies=d.get("dependencies", []),
            module=d.get("module"), kind=d.get("kind", "new"), status=d.get("status", "proposed"),
            people=d.get("people", []),
        )
    if c.type == "task":
        return Task(
            **common, workspace_id=meeting.workspace_id, project_id=meeting.project_id,
            title=d["title"][:300], description=d.get("description", ""),
            assignee_member_id=c.assignee_member_id, assignee_raw_name=d.get("assignee_name"),
            assignment_type=d.get("assignment_type"), due_date=c.due_date, due_raw_text=d.get("due_text"),
            due_needs_confirmation=bool(d.get("due_needs_confirmation")), priority=d.get("priority"),
            priority_source=d.get("priority_source"), status="todo", publication="draft", source="ai",
            related_feature=d.get("related_feature"), dependencies=d.get("dependencies", []),
            blockers=d.get("blockers", ""),
        )
    model, fields = FIELD_MAP[c.type]
    kwargs = {f: d.get(f) for f in fields if d.get(f) is not None}
    return model(**common, **kwargs)


async def run_extraction(meeting_id: uuid.UUID, llm: LLMProvider | None = None) -> uuid.UUID | None:
    from app.pipeline.process import fail, set_stage

    settings = get_settings()
    await set_stage(meeting_id, "extract", 0.0, status="processing", error=None)
    sm = db.sessionmaker()
    try:
        llm = llm or _llm()
    except Exception as e:
        await fail(meeting_id, f"LLM not configured: {e}")
        return None

    async with sm() as s:
        meeting = await s.get(Meeting, meeting_id)
        if meeting is None:
            return None
        participants, members, speakers, roster, lines, seg_by_ref = await load_inputs(s, meeting)
        project = await s.get(Project, meeting.project_id) if meeting.project_id else None
        if not lines:
            await set_stage(meeting_id, "done", 1.0, status="ready")
            return None
        run = ExtractionRun(meeting_id=meeting_id, model=getattr(llm, "model", "unknown"),
                            prompt_version=prompts.PROMPT_VERSION)
        s.add(run)
        await s.commit()
        run_id = run.id
        ctx = MeetingContext(
            title=meeting.title, meeting_dt=_meeting_local_dt(meeting), timezone=meeting.timezone,
            participants=[p.display_name for p in participants], members=[m.display_name for m in members],
            project=project.name if project else None,
        )

    import asyncio

    loop = asyncio.get_running_loop()

    def progress(p: float):
        loop.create_task(set_stage(meeting_id, "extract", round(p, 2)))

    try:
        result = await extract(llm, lines, roster, ctx, settings.llm_window_tokens, progress)
    except Exception as e:
        log.exception("extraction failed")
        async with sm() as s:
            run = await s.get(ExtractionRun, run_id)
            run.status, run.error, run.finished_at = "failed", str(e)[:2000], datetime.now(UTC)
            await s.commit()
        await fail(meeting_id, f"Extraction failed: {e}")
        return run_id

    async with sm() as s:
        meeting = await s.get(Meeting, meeting_id)
        # Re-runs replace unreviewed AI output but keep anything a human approved or edited.
        kept: dict[str, list[str]] = {}
        for typ, model in ITEM_MODELS.items():
            q = delete(model).where(model.meeting_id == meeting_id, model.review_status.in_(("pending", "rejected")))
            if model is Task:
                q = q.where(Task.source == "ai", Task.publication == "draft")
            await s.execute(q)
            title_col = getattr(model, "title", None) or getattr(model, "text", None) or getattr(model, "topic", None)
            if title_col is not None:
                kept[typ] = [normalize(t) for t in (await s.scalars(
                    select(title_col).where(model.meeting_id == meeting_id)
                )).all()]
        await s.execute(delete(Evidence).where(
            Evidence.meeting_id == meeting_id,
            ~Evidence.item_id.in_(_kept_ids_subquery(meeting_id)),
        ))

        open_tasks = (await s.execute(
            select(Task.id, Task.title).where(
                Task.workspace_id == meeting.workspace_id, Task.status != "done",
                (Task.meeting_id != meeting_id) | Task.meeting_id.is_(None),
            )
        )).all()

        for c in result.candidates:
            if any(fuzz.token_set_ratio(normalize(c.title), k) >= 92 for k in kept.get(c.type, [])):
                continue  # already approved in a previous run
            if c.type == "task":
                dup = next((tid for tid, t in open_tasks if fuzz.token_set_ratio(normalize(c.title), normalize(t)) >= 90), None)
                if dup:
                    c.reasons.append(f"possible_duplicate_of_task:{dup}")
            rec = _build_record(c, meeting, run_id)
            s.add(rec)
            await s.flush()
            for e in c.evidence:
                seg = seg_by_ref.get(e.ref)
                if seg:
                    s.add(Evidence(meeting_id=meeting_id, item_type=c.type, item_id=rec.id, segment_id=seg.id,
                                   quote=e.quote[:2000]))

        if result.summary:
            sm_ = result.summary
            summary = MeetingSummary(
                meeting_id=meeting_id, run_id=run_id, executive_summary=sm_.executive_summary,
                objectives=sm_.objectives, main_topics=sm_.main_topics, outcomes=sm_.outcomes,
                overall_status=sm_.overall_status, confidence=None, ai_generated=True,
            )
            s.add(summary)
            await s.flush()
            for ev in sm_.evidence[:20]:
                seg = seg_by_ref.get(ev.segment)
                if seg:
                    s.add(Evidence(meeting_id=meeting_id, item_type="summary", item_id=summary.id,
                                   segment_id=seg.id, quote=ev.quote[:2000]))

        # Speaker suggestions (never applied automatically)
        part_by_name = {p.display_name: p for p in participants}
        member_names = {str(m.id): m.display_name for m in members}
        for sug in result.speaker_suggestions:
            sp = next((x for x in speakers.values() if x.label == sug.label and not x.confirmed), None)
            target = part_by_name.get(sug.name)
            if target is None:
                target = next((p for p in participants if p.member_id and member_names.get(str(p.member_id)) == sug.name), None)
            if sp and target:
                sp = await s.get(Speaker, sp.id)
                sp.suggested_participant_id = target.id
                sp.suggestion_reason = sug.reason
                seg = seg_by_ref.get(sug.segment_ref)
                sp.suggestion_segment_id = seg.id if seg else None

        run = await s.get(ExtractionRun, run_id)
        run.status, run.finished_at = "done", datetime.now(UTC)
        run.llm_calls, run.prompt_tokens = result.usage.calls, result.usage.prompt_tokens
        run.completion_tokens, run.dropped_items = result.usage.completion_tokens, result.dropped[:200]
        await s.commit()

    await set_stage(meeting_id, "done", 1.0, status="ready")
    return run_id


def _kept_ids_subquery(meeting_id: uuid.UUID):
    from sqlalchemy import union_all

    return union_all(*[
        select(model.id).where(model.meeting_id == meeting_id) for model in ITEM_MODELS.values()
    ])
