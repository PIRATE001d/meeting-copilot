"""LLM extraction: per-window extraction → validation → consolidation → summary.
Pure logic (no database) so it can be tested with a fake LLM."""

import json
import logging
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ValidationError
from rapidfuzz import fuzz

from app.pipeline.extract import prompts
from app.pipeline.extract.assignees import Roster, verify_assignment
from app.pipeline.extract.chunker import Line, windows
from app.pipeline.extract.deadlines import resolve_deadline
from app.pipeline.extract.schemas import (
    ITEM_LISTS,
    MergeResult,
    SummaryX,
    TaskX,
    WindowExtraction,
)
from app.pipeline.extract.validate import (
    CheckedEvidence,
    JSONParseError,
    check_evidence,
    normalize,
    parse_json_object,
    text_mentions,
)
from app.providers.llm.base import LLMProvider

log = logging.getLogger(__name__)

LOW_CONFIDENCE = 0.6
TYPE_OF_LIST = {
    "key_points": "key_point", "decisions": "decision", "ideas": "idea", "features": "feature",
    "issues": "issue", "questions": "question", "tasks": "task",
}


@dataclass
class Usage:
    calls: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0


@dataclass
class Candidate:
    type: str
    data: dict[str, Any]
    evidence: list[CheckedEvidence]
    confidence: float
    reasons: list[str] = field(default_factory=list)
    first_pos: int = 0
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:8])
    # task-only resolved fields
    assignee_member_id: uuid.UUID | None = None
    due_date: date | None = None

    @property
    def title(self) -> str:
        return str(self.data.get("title") or self.data.get("text") or self.data.get("topic") or "")

    @property
    def needs_review(self) -> bool:
        return bool(self.reasons)


@dataclass
class SpeakerSuggestion:
    label: str
    name: str
    member_or_participant: str
    segment_ref: str
    reason: str


@dataclass
class ExtractionResult:
    candidates: list[Candidate]
    summary: SummaryX | None
    speaker_suggestions: list[SpeakerSuggestion]
    dropped: list[dict]
    usage: Usage


@dataclass
class MeetingContext:
    title: str
    meeting_dt: datetime  # local time in the meeting's timezone
    timezone: str
    participants: list[str]
    members: list[str]
    project: str | None
    language: str = "the language used in the meeting"


# ---------------------------------------------------------------- LLM plumbing


async def call_json(llm: LLMProvider, system: str, user: str, schema: type[BaseModel], usage: Usage,
                    max_retries: int = 2, max_tokens: int = 8000) -> BaseModel:
    messages: list[dict] = [{"role": "user", "content": user}]
    last_error = ""
    for _ in range(max_retries + 1):
        res = await llm.complete(system, messages, json_mode=True, max_tokens=max_tokens)
        usage.calls += 1
        usage.prompt_tokens += res.prompt_tokens
        usage.completion_tokens += res.completion_tokens
        try:
            return schema.model_validate(parse_json_object(res.text))
        except (JSONParseError, ValidationError) as e:
            last_error = str(e)[:1500]
            log.warning("LLM output failed validation: %s", last_error[:200])
            messages = [
                *messages,
                {"role": "assistant", "content": res.text[:6000]},
                {"role": "user", "content": f"Your previous output was invalid:\n{last_error}\n"
                                            "Return ONLY the corrected JSON object."},
            ]
    raise ValueError(f"LLM did not return valid JSON after {max_retries + 1} attempts: {last_error[:300]}")


# ---------------------------------------------------------------- validation


def _validate_window(
    wx: WindowExtraction, by_ref: dict[str, Line], order: dict[str, int], roster: Roster, ctx: MeetingContext,
    dropped: list[dict],
) -> list[Candidate]:
    out: list[Candidate] = []
    for list_name in ITEM_LISTS:
        for item in getattr(wx, list_name):
            typ = TYPE_OF_LIST[list_name]
            ev = check_evidence(item.evidence, by_ref, order)
            data = item.model_dump(exclude={"evidence", "confidence", "ambiguity"})
            title = data.get("title") or data.get("text") or data.get("topic") or ""
            if not str(title).strip():
                dropped.append({"type": typ, "reason": "empty_title", "item": data})
                continue
            if not ev:
                dropped.append({"type": typ, "title": title, "reason": "no_verifiable_evidence",
                                "cited": [e.model_dump() for e in item.evidence]})
                continue
            c = Candidate(typ, data, ev, item.confidence, first_pos=min(order[e.ref] for e in ev))
            if item.ambiguity:
                c.reasons.append(f"ai_flagged: {item.ambiguity}")
            if item.confidence < LOW_CONFIDENCE:
                c.reasons.append("low_confidence")
            if typ == "task":
                _validate_task(c, item, by_ref, roster, ctx)
            out.append(c)
    return out


def _validate_task(c: Candidate, t: TaskX, by_ref: dict[str, Line], roster: Roster, ctx: MeetingContext) -> None:
    chk = verify_assignment(roster, t.assignee_name, t.assignment_type, t.assignment_segment, by_ref)
    c.assignee_member_id = chk.member_id
    c.data["assignee_name"] = chk.raw_name
    c.data["assignment_type"] = chk.assignment_type
    c.reasons.extend(chk.reasons)
    if chk.member_id is None and chk.raw_name and "assignee_unverified" in chk.reasons:
        c.data["assignment_type"] = None
    if chk.member_id and t.assignment_segment in by_ref and all(e.ref != t.assignment_segment for e in c.evidence):
        c.evidence.append(CheckedEvidence(t.assignment_segment, by_ref[t.assignment_segment].text))

    # Deadline: the spoken phrase must appear in the cited evidence, then we compute the date.
    c.data["due_needs_confirmation"] = False
    if t.due_text:
        evidence_text = " ".join(by_ref[e.ref].text for e in c.evidence)
        if not text_mentions(evidence_text, t.due_text):
            c.reasons.append("deadline_unverified")
            c.data["due_needs_confirmation"] = True
        else:
            d = resolve_deadline(t.due_text, ctx.meeting_dt)
            if d:
                c.due_date = d.due
                c.data["due_needs_confirmation"] = d.needs_confirmation
                if d.needs_confirmation:
                    c.reasons.append(f"deadline_needs_confirmation: {d.note}" if d.note else "deadline_needs_confirmation")

    # Priority: "stated" must be explicit; never infer critical.
    if t.priority:
        if t.priority_basis == "stated":
            c.data["priority_source"] = "stated"
        else:
            c.data["priority_source"] = "ai_suggested"
            if t.priority == "critical":
                c.data["priority"] = "high"
                c.reasons.append("priority_downgraded_from_critical")
    else:
        c.data["priority_source"] = None


# ---------------------------------------------------------------- consolidation


def _same(a: Candidate, b: Candidate) -> bool:
    if a.type != b.type:
        return False
    ta, tb = normalize(a.title), normalize(b.title)
    if not ta or not tb:
        return False
    return fuzz.token_set_ratio(ta, tb) >= 92 or ta == tb


def _merge(group: list[Candidate]) -> Candidate:
    """Merge duplicates; later statements win for scalar fields, lists are unioned."""
    group = sorted(group, key=lambda c: c.first_pos)
    base = group[0]
    data = dict(base.data)
    evidence = list(base.evidence)
    reasons = list(base.reasons)
    member_id, due = base.assignee_member_id, base.due_date
    for later in group[1:]:
        for k, v in later.data.items():
            if isinstance(v, list):
                cur = data.get(k) or []
                data[k] = cur + [x for x in v if x not in cur]
            elif k in ("title", "text", "topic") and data.get(k):
                continue  # keep the first wording of the title
            elif v not in (None, "", False):
                if base.type == "task" and k in ("assignee_name", "due_text") and data.get(k) and data[k] != v:
                    reasons.append(f"{k.split('_')[0]}_changed_during_meeting: '{data[k]}' → '{v}'")
                if k in ("description", "detail", "summary") and data.get(k) and v not in data[k]:
                    data[k] = f"{data[k]} {v}" if len(data[k]) < 600 else data[k]
                else:
                    data[k] = v
        if later.assignee_member_id:
            member_id = later.assignee_member_id
        if later.due_date:
            due = later.due_date
        for e in later.evidence:
            if all(e.ref != x.ref for x in evidence):
                evidence.append(e)
        reasons.extend(r for r in later.reasons if r not in reasons)
    # A reason from an earlier mention can be superseded once a later mention resolved it.
    if member_id:
        reasons = [r for r in reasons if not r.startswith(("assignee_unverified", "assignee_not_in", "assignee_amb"))]
    if due:
        reasons = [r for r in reasons if r != "deadline_unverified"]
    merged = Candidate(base.type, data, evidence, max(c.confidence for c in group), reasons, base.first_pos)
    merged.assignee_member_id, merged.due_date = member_id, due
    return merged


def dedupe(cands: list[Candidate]) -> list[Candidate]:
    groups: list[list[Candidate]] = []
    for c in sorted(cands, key=lambda c: c.first_pos):
        for g in groups:
            if _same(g[0], c):
                g.append(c)
                break
        else:
            groups.append([c])
    return [_merge(g) if len(g) > 1 else g[0] for g in groups]


async def llm_consolidate(llm: LLMProvider, cands: list[Candidate], usage: Usage) -> list[Candidate]:
    by_type: dict[str, list[dict]] = {}
    for c in cands:
        desc = str(c.data.get("description") or c.data.get("detail") or c.data.get("summary") or "")[:200]
        by_type.setdefault(c.type, []).append({"id": c.id, "title": c.title, "description": desc})
    if not any(len(v) > 1 for v in by_type.values()):
        return cands
    payload = json.dumps({t: v for t, v in by_type.items() if len(v) > 1}, ensure_ascii=False)
    try:
        res = await call_json(llm, prompts.CONSOLIDATE_SYSTEM, f"Candidates by type:\n{payload}", MergeResult,
                              usage, max_tokens=2000)
    except Exception as e:  # consolidation is best effort; deterministic dedupe already ran
        log.warning("LLM consolidation skipped: %s", e)
        return cands
    by_id = {c.id: c for c in cands}
    used: set[str] = set()
    merged: list[Candidate] = []
    for g in res.groups:
        members = [by_id[i] for i in dict.fromkeys(g.ids) if i in by_id and i not in used]
        if len(members) < 2 or len({m.type for m in members}) != 1:
            continue
        used.update(m.id for m in members)
        merged.append(_merge(members))
    merged.extend(c for c in cands if c.id not in used)
    return sorted(merged, key=lambda c: c.first_pos)


# ---------------------------------------------------------------- speaker suggestions


def speaker_suggestions(wxs: list[WindowExtraction], by_ref: dict[str, Line], roster: Roster) -> list[SpeakerSuggestion]:
    found: dict[str, set[str]] = {}
    proof: dict[str, tuple[str, str]] = {}
    for wx in wxs:
        for s in wx.speaker_identifications:
            line = by_ref.get(s.segment)
            res = roster.resolve(s.name)
            if line is None or res.status != "resolved" or not roster.mentioned_in(line.text, res.name):
                continue  # the cited segment must actually contain the name
            found.setdefault(s.speaker_label, set()).add(res.name)
            proof[s.speaker_label] = (s.segment, s.reason)
    out = []
    for label, names in found.items():
        if len(names) == 1:  # conflicting identifications → no suggestion
            name = next(iter(names))
            out.append(SpeakerSuggestion(label, name, name, *proof[label]))
    return out


# ---------------------------------------------------------------- main entry


async def extract(llm: LLMProvider, lines: list[Line], roster: Roster, ctx: MeetingContext,
                  window_tokens: int = 6000, on_progress=None) -> ExtractionResult:
    usage = Usage()
    dropped: list[dict] = []
    by_ref = {ln.ref: ln for ln in lines}
    order = {ln.ref: i for i, ln in enumerate(lines)}
    wins = windows(lines, window_tokens)
    context = prompts.build_context(
        ctx.title, ctx.meeting_dt.strftime("%A %Y-%m-%d %H:%M"), ctx.timezone, ctx.participants, ctx.members,
        ctx.project,
    )
    system = prompts.EXTRACTION_SYSTEM.format(context=context, language=ctx.language)
    wxs: list[WindowExtraction] = []
    cands: list[Candidate] = []
    for i, win in enumerate(wins):
        part = f" (part {i + 1} of {len(wins)}; parts overlap slightly)" if len(wins) > 1 else ""
        user = prompts.EXTRACTION_USER.format(part=part, transcript="\n".join(ln.render() for ln in win))
        wx = await call_json(llm, system, user, WindowExtraction, usage)
        wxs.append(wx)
        cands.extend(_validate_window(wx, by_ref, order, roster, ctx, dropped))
        if on_progress:
            on_progress((i + 1) / (len(wins) + 1))

    cands = dedupe(cands)
    if len(wins) > 1:
        cands = await llm_consolidate(llm, cands, usage)
        summary = await _summarize(llm, wxs, cands, ctx, usage)
    else:
        summary = wxs[0].summary if wxs else None
    return ExtractionResult(cands, summary, speaker_suggestions(wxs, by_ref, roster), dropped, usage)


async def _summarize(llm, wxs: list[WindowExtraction], cands: list[Candidate], ctx: MeetingContext,
                     usage: Usage) -> SummaryX | None:
    parts = [
        {"part": i + 1, **(wx.summary.model_dump(exclude={"evidence"}) if wx.summary else {})}
        for i, wx in enumerate(wxs)
    ]
    items = [{"type": c.type, "title": c.title} for c in cands]
    user = json.dumps({"parts": parts, "items": items}, ensure_ascii=False)
    try:
        return await call_json(
            llm, prompts.SUMMARY_SYSTEM.replace("{language}", ctx.language), user, SummaryX, usage, max_tokens=2000
        )
    except Exception as e:
        log.warning("summary pass failed: %s", e)
        first = next((wx.summary for wx in wxs if wx.summary), None)
        return first
