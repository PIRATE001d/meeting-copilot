"""Post-meeting report (14 sections) as JSON and Markdown. Rejected items are excluded."""

import uuid
from collections import defaultdict

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse
from sqlalchemy import select

from app.api.items import meeting_items
from app.api.meetings import get_meeting
from app.core.deps import SessionDep, Viewer
from app.models import Project, WorkspaceMember
from app.pipeline.extract.chunker import fmt_ts

router = APIRouter(prefix="/workspaces/{workspace_id}/meetings/{meeting_id}", tags=["report"])


async def build_report(session, workspace_id: uuid.UUID, meeting_id: uuid.UUID) -> dict:
    m = await get_meeting(session, workspace_id, meeting_id, with_participants=True)
    items = await meeting_items(session, meeting_id)
    live = {k: [i for i in v if i["review_status"] != "rejected"] for k, v in items.items() if isinstance(v, list)}
    members = {str(x.id): x.display_name for x in (await session.scalars(
        select(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id))).all()}
    project = await session.get(Project, m.project_id) if m.project_id else None

    tasks = live["tasks"]
    for t in tasks:
        t["assignee_display"] = members.get(t["assignee_member_id"] or "", None)

    by_assignee: dict[str, list] = defaultdict(list)
    for t in tasks:
        by_assignee[t["assignee_display"] or "Unassigned"].append(t)

    features_by_module: dict[str, list] = defaultdict(list)
    for f in live["features"]:
        features_by_module[f.get("module") or "General"].append(f)

    refs = []
    for k in ("decisions", "features", "tasks", "issues", "questions", "ideas", "key_points"):
        for i in live[k]:
            for e in i["evidence"]:
                refs.append({"type": i["type"], "title": i.get("title") or i.get("text") or i.get("topic"),
                             "ref": e["ref"], "start_ms": e["start_ms"], "speaker": e["speaker"], "quote": e["quote"]})
    refs.sort(key=lambda r: r["start_ms"])

    return {
        "overview": {
            "title": m.title, "date": (m.scheduled_at or m.started_at or m.created_at).isoformat(),
            "timezone": m.timezone, "duration_s": m.duration_s, "project": project.name if project else None,
            "participants": [p.display_name for p in m.participants], "status": m.status,
        },
        "executive_summary": items["summary"],
        "discussion_points": live["key_points"],
        "decisions": [d for d in live["decisions"] if d["finality"] == "final"],
        "ideas": live["ideas"],
        "features": {mod: fs for mod, fs in sorted(features_by_module.items())},
        "problems": live["issues"],
        "tasks": tasks,
        "assignments": dict(sorted(by_assignee.items(), key=lambda kv: (kv[0] == "Unassigned", kv[0]))),
        "deadlines": sorted([t for t in tasks if t["due_date"] or t["due_raw_text"]],
                            key=lambda t: t["due_date"] or "9999"),
        "questions_answered": [q for q in live["questions"] if q["answered"]],
        "pending_decisions": (
            [d for d in live["decisions"] if d["finality"] == "provisional"]
            + [f for f in live["features"] if f["status"] in ("proposed", "under_discussion")]
        ),
        "follow_ups": [q for q in live["questions"] if not q["answered"] or q["follow_up"]]
        + [i for i in live["issues"] if i["status"] == "open"],
        "references": refs,
        "needs_review_count": sum(1 for v in live.values() for i in v if i["needs_review"] and i["review_status"] == "pending"),
    }


@router.get("/report")
async def report_json(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Viewer, session: SessionDep):
    return await build_report(session, workspace_id, meeting_id)


def _ev(item) -> str:
    if not item["evidence"]:
        return ""
    e = item["evidence"][0]
    return f" _({e['ref']} · {fmt_ts(e['start_ms'])} · {e['speaker']})_"


def _flag(item) -> str:
    return " ⚠️ needs review" if item.get("needs_review") and item.get("review_status") == "pending" else ""


def to_markdown(r: dict) -> str:
    o = r["overview"]
    L = [f"# {o['title']}", ""]
    L += [f"- **Date:** {o['date'][:16].replace('T', ' ')} ({o['timezone']})"]
    if o["duration_s"]:
        L += [f"- **Duration:** {int(o['duration_s'] // 60)} min"]
    if o["project"]:
        L += [f"- **Project:** {o['project']}"]
    L += [f"- **Participants:** {', '.join(o['participants']) or '—'}", ""]

    def section(n, title, rows):
        L.extend([f"## {n}. {title}", ""])
        L.extend(rows or ["_None._"])
        L.append("")

    s = r["executive_summary"]
    rows = []
    if s:
        rows.append(s["executive_summary"])
        if s.get("outcomes"):
            rows += ["", "**Outcomes:**", *[f"- {x}" for x in s["outcomes"]]]
        if s.get("overall_status"):
            rows += ["", f"**Status:** {s['overall_status']}"]
    L.extend(["## 1. Meeting overview", "", "See above.", ""])
    section(2, "Executive summary", rows)
    section(3, "Main discussion points", [f"- **{k['topic']}** — {k['summary']}{_ev(k)}" for k in r["discussion_points"]])
    section(4, "Decisions made", [f"- **{d['title']}** — {d['detail']}{_ev(d)}{_flag(d)}" for d in r["decisions"]])
    section(5, "Proposed ideas", [f"- **{i['title']}** ({i['status']}) — {i['description']}"
                                  f"{' — suggested by ' + i['suggested_by'] if i.get('suggested_by') else ''}{_ev(i)}" for i in r["ideas"]])
    rows = []
    for mod, fs in r["features"].items():
        rows.append(f"### {mod}")
        for f in fs:
            rows.append(f"- **{f['title']}** `{f['status']}` `{f['kind']}` — {f['description']}{_ev(f)}{_flag(f)}")
            for req in f.get("functional_reqs") or []:
                rows.append(f"  - {req}")
        rows.append("")
    section(6, "Features & requirements", rows)
    section(7, "Problems & blockers", [f"- **{i['title']}** ({i['kind']}{', ' + i['severity'] if i.get('severity') else ''}) — {i['description']}{_ev(i)}" for i in r["problems"]])

    def task_line(t):
        who = t.get("assignee_display") or (f"suggested: {t['assignee_raw_name']} (unverified)" if t.get("assignee_raw_name") else "Unassigned")
        due = t["due_date"] or (f"“{t['due_raw_text']}” (to confirm)" if t.get("due_raw_text") else "")
        bits = [who] + ([f"due {due}"] if due else []) + ([t["priority"]] if t.get("priority") else [])
        return f"- [ ] **{t['title']}** — {' · '.join(bits)}{_ev(t)}{_flag(t)}"

    section(8, "Tasks & action items", [task_line(t) for t in r["tasks"]])
    rows = []
    for who, ts in r["assignments"].items():
        rows.append(f"**{who}:** " + "; ".join(t["title"] for t in ts))
    section(9, "Task assignments", rows)
    section(10, "Deadlines", [f"- {t['due_date'] or 'TBD'} — {t['title']} ({t.get('due_raw_text') or ''})" for t in r["deadlines"]])
    section(11, "Questions & answers", [f"- **Q:** {q['text']}  \n  **A:** {q['answer']}{' — ' + q['answered_by'] if q.get('answered_by') else ''}{_ev(q)}" for q in r["questions_answered"]])
    section(12, "Pending decisions", [f"- **{x.get('title')}** ({x.get('finality') or x.get('status')}){_ev(x)}" for x in r["pending_decisions"]])
    section(13, "Follow-up topics", [f"- {x.get('text') or x.get('title')}{_ev(x)}" for x in r["follow_ups"]])
    section(14, "References & timestamps", [f"- `{x['ref']}` {fmt_ts(x['start_ms'])} {x['speaker']}: “{x['quote']}” → {x['type']}: {x['title']}" for x in r["references"]])
    return "\n".join(L)


@router.get("/report.md", response_class=PlainTextResponse)
async def report_md(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Viewer, session: SessionDep):
    return PlainTextResponse(to_markdown(await build_report(session, workspace_id, meeting_id)),
                             media_type="text/markdown; charset=utf-8")
