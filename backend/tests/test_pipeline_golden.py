"""End-to-end: transcript import → extraction (fake LLM) → validation → review → publish → board."""

import json
import uuid

import pytest

from app.pipeline import process
from app.pipeline.extract import runner
from app.pipeline.transcript_import import ImportedSegment
from app.providers.llm.fake import FakeLLM
from app.workers import queue

TRANSCRIPT = """[00:00:05] Ahmed: We need to implement authentication.
[00:00:12] Mohamed: I think Google login would be better.
[00:00:20] Ahmed: Agreed. Let's include Google authentication in the next release.
[00:00:28] Youssef: I can handle the backend.
[00:00:40] Ahmed: Mohamed, can you handle the authentication API?
[00:00:50] Ahmed: Someone needs to investigate the checkout bug.
[00:01:00] Ahmed: Youssef should finish the Stripe integration by Friday.
[00:01:10] Ahmed: I will send the report tomorrow.
[00:01:20] Mohamed: Should we support Apple login too?
[00:01:30] Ahmed: Let's discuss that next week.
"""


def ev(seg, quote):
    return [{"segment": seg, "quote": quote}]


LLM_OUTPUT = {
    "summary": {"executive_summary": "The team agreed on Google authentication for the next release.",
                "objectives": ["Plan authentication"], "main_topics": ["Authentication", "Stripe"],
                "outcomes": ["Google auth approved"], "overall_status": "Scope agreed",
                "evidence": ev("S0003", "Let's include Google authentication")},
    "key_points": [{"topic": "Authentication approach", "summary": "Google login preferred",
                    "category": "technical", "evidence": ev("S0002", "Google login would be better"), "confidence": 0.9}],
    "decisions": [{"title": "Use Google authentication", "detail": "Ship in next release", "reasoning": "Simpler",
                   "finality": "final", "people": ["Ahmed", "Mohamed"],
                   "evidence": ev("S0003", "Agreed. Let's include Google authentication in the next release"),
                   "confidence": 0.95}],
    "ideas": [],
    "features": [{"title": "Google authentication", "description": "Login with Google", "status": "approved",
                  "kind": "new", "module": "Auth",
                  "evidence": ev("S0001", "We need to implement authentication") + ev("S0003", "Google authentication"),
                  "confidence": 0.9}],
    "issues": [{"title": "Checkout bug", "description": "Bug in checkout", "kind": "technical",
                "evidence": ev("S0006", "investigate the checkout bug"), "confidence": 0.8}],
    "questions": [{"text": "Should we support Apple login?", "asked_by": "Mohamed", "answered": False,
                   "follow_up": True, "evidence": ev("S0009", "Should we support Apple login too?"), "confidence": 0.9}],
    "tasks": [
        {"title": "Implement Google auth backend", "assignee_name": "Youssef", "assignment_type": "volunteered",
         "assignment_segment": "S0004", "evidence": ev("S0004", "I can handle the backend"), "confidence": 0.9},
        {"title": "Implement authentication API", "assignee_name": "Mohamed", "assignment_type": "direct",
         "assignment_segment": "S0005", "evidence": ev("S0005", "can you handle the authentication API"), "confidence": 0.9},
        {"title": "Implement the authentication API", "assignee_name": "Mohamed", "assignment_type": "direct",
         "assignment_segment": "S0005", "evidence": ev("S0005", "Mohamed, can you handle"), "confidence": 0.8},
        {"title": "Investigate the checkout bug", "assignee_name": None,
         "evidence": ev("S0006", "Someone needs to investigate the checkout bug"), "confidence": 0.9},
        {"title": "Finish the Stripe integration", "assignee_name": "Youssef", "assignment_type": "direct",
         "assignment_segment": "S0007", "due_text": "by Friday",
         "evidence": ev("S0007", "Youssef should finish the Stripe integration by Friday"), "confidence": 0.95},
        {"title": "Send the report", "assignee_name": "Ahmed", "assignment_type": "self_commit",
         "assignment_segment": "S0008", "due_text": "tomorrow", "priority": "critical", "priority_basis": "inferred",
         "evidence": ev("S0008", "I will send the report tomorrow"), "confidence": 0.95},
        # fabricated: quote does not exist in the transcript → must be dropped
        {"title": "Deploy to production", "assignee_name": "Mohamed", "assignment_type": "direct",
         "assignment_segment": "S0002", "evidence": ev("S0002", "we will deploy to production today"), "confidence": 0.9},
        # wrong owner: S0001 was spoken by Ahmed and doesn't name Mohamed → assignee removed, flagged
        {"title": "Design the login page", "assignee_name": "Mohamed", "assignment_type": "volunteered",
         "assignment_segment": "S0001", "evidence": ev("S0001", "We need to implement authentication"), "confidence": 0.6},
    ],
    "speaker_identifications": [],
}


@pytest.fixture
async def run_inline():
    """Run queued jobs inline instead of via Redis/arq."""
    async def enqueue(job, *args):
        if job == "process_transcript":
            await process.process_imported_transcript(uuid.UUID(args[0]), [ImportedSegment(**s) for s in args[1]])
        elif job == "run_extraction":
            await runner.run_extraction(uuid.UUID(args[0]))
    old = queue.enqueue
    queue.set_enqueue(enqueue)
    yield
    queue.set_enqueue(old)
    runner.set_llm_factory(None)


async def test_full_flow(client, ws, run_inline):
    wid = ws["id"]
    members = {m["display_name"]: m["id"] for m in (await client.get(f"/api/v1/workspaces/{wid}/members")).json()}
    fake = FakeLLM([json.dumps(LLM_OUTPUT)])
    runner.set_llm_factory(lambda: fake)

    r = await client.post(f"/api/v1/workspaces/{wid}/meetings", json={
        "title": "Auth planning", "scheduled_at": "2026-11-11T10:00:00+01:00",
        "participants": [{"display_name": n, "member_id": members[n]} for n in ("Ahmed", "Mohamed", "Youssef")],
    })
    assert r.status_code == 201, r.text
    mid = r.json()["id"]
    r = await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/transcript-import", json={"text": TRANSCRIPT})
    assert r.status_code == 202, r.text

    st = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/status")).json()
    assert st["status"] == "ready", st

    # speakers came from the transcript and were matched to participants
    tr = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/transcript")).json()
    assert len(tr["segments"]) == 10 and all(s["confirmed"] for s in tr["speakers"])

    # the prompt saw identified speaker names
    assert "[S0004 | 00:00:28 | Youssef] I can handle the backend." in fake.calls[0][1][0]["content"]

    items = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/items")).json()
    tasks = {t["title"]: t for t in items["tasks"]}
    assert "Deploy to production" not in tasks, "fabricated task must be dropped"
    assert sum("authentication API" in t for t in tasks) == 1, "duplicate task must be merged"

    assert tasks["Implement Google auth backend"]["assignee_member_id"] == members["Youssef"]
    assert tasks["Implement authentication API"]["assignee_member_id"] == members["Mohamed"]
    assert tasks["Investigate the checkout bug"]["assignee_member_id"] is None
    stripe = tasks["Finish the Stripe integration"]
    assert stripe["assignee_member_id"] == members["Youssef"] and stripe["due_date"] == "2026-11-13"
    report_task = tasks["Send the report"]
    assert report_task["assignee_member_id"] == members["Ahmed"] and report_task["due_date"] == "2026-11-12"
    assert report_task["priority"] == "high" and report_task["priority_source"] == "ai_suggested"
    login = tasks["Design the login page"]
    assert login["assignee_member_id"] is None and "assignee_unverified" in login["review_reasons"]
    assert login["needs_review"]
    assert all(t["publication"] == "draft" and t["source"] == "ai" for t in tasks.values())
    assert all(t["evidence"] for t in tasks.values()), "every item links to transcript evidence"
    assert items["decisions"][0]["finality"] == "final"
    assert items["features"][0]["status"] == "approved"
    assert items["summary"]["executive_summary"].startswith("The team agreed")

    # nothing reaches the board before approval
    assert (await client.get(f"/api/v1/workspaces/{wid}/tasks")).json() == []

    # edit one draft (assign the bug to Mohamed), then publish selected tasks
    bug = tasks["Investigate the checkout bug"]
    r = await client.patch(f"/api/v1/workspaces/{wid}/tasks/{bug['id']}", json={"assignee_member_id": members["Mohamed"]})
    assert r.status_code == 200 and r.json()["review_status"] == "edited"
    r = await client.post(f"/api/v1/workspaces/{wid}/tasks/publish", json={"ids": [bug["id"], stripe["id"]]})
    assert r.json() == {"published": 2}
    board = (await client.get(f"/api/v1/workspaces/{wid}/tasks")).json()
    assert {t["title"] for t in board} == {"Investigate the checkout bug", "Finish the Stripe integration"}

    # reject an item; it disappears from the report
    kp = items["key_points"][0]
    r = await client.post(f"/api/v1/workspaces/{wid}/items/bulk-review",
                          json={"items": [{"type": "key_point", "id": kp["id"]}], "review_status": "rejected"})
    assert r.json() == {"updated": 1}
    rep = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/report")).json()
    assert rep["discussion_points"] == []
    assert rep["assignments"]["Youssef"] and rep["follow_ups"]
    md = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/report.md")).text
    assert "## 8. Tasks & action items" in md and "Finish the Stripe integration" in md

    # task history records the edit and the publish
    hist = (await client.get(f"/api/v1/workspaces/{wid}/tasks/{bug['id']}/history")).json()
    assert [h["action"] for h in hist] == ["updated", "published"]

    # re-running extraction keeps approved/edited work and does not duplicate it
    runner.set_llm_factory(lambda: FakeLLM([json.dumps(LLM_OUTPUT)]))
    r = await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/extract")
    assert r.status_code == 202
    items2 = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/items")).json()
    titles = [t["title"] for t in items2["tasks"]]
    assert titles.count("Investigate the checkout bug") == 1
    assert titles.count("Finish the Stripe integration") == 1
    assert len(items2["key_points"]) == 1  # rejected one replaced by a fresh pending one


async def test_invalid_json_is_retried(client, ws, run_inline):
    wid = ws["id"]
    fake = FakeLLM(["sorry, here is the data: {not json", json.dumps({"tasks": []})])
    runner.set_llm_factory(lambda: fake)
    mid = (await client.post(f"/api/v1/workspaces/{wid}/meetings", json={"title": "t"})).json()["id"]
    await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/transcript-import", json={"text": "Ahmed: hello"})
    assert (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/status")).json()["status"] == "ready"
    assert len(fake.calls) == 2 and "invalid" in fake.calls[1][1][-1]["content"]


async def test_llm_failure_marks_meeting_failed(client, ws, run_inline):
    wid = ws["id"]
    runner.set_llm_factory(lambda: FakeLLM(["nope", "still nope", "never json"]))
    mid = (await client.post(f"/api/v1/workspaces/{wid}/meetings", json={"title": "t"})).json()["id"]
    await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/transcript-import", json={"text": "Ahmed: hello"})
    st = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}/status")).json()
    assert st["status"] == "failed" and "Extraction failed" in st["error"]


async def test_search_and_overview(client, ws, run_inline):
    wid = ws["id"]
    runner.set_llm_factory(lambda: FakeLLM([json.dumps(LLM_OUTPUT)]))
    mid = (await client.post(f"/api/v1/workspaces/{wid}/meetings", json={"title": "Auth planning"})).json()["id"]
    await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/transcript-import", json={"text": TRANSCRIPT})
    r = (await client.get(f"/api/v1/workspaces/{wid}/search", params={"q": "stripe integration"})).json()
    assert r["segments"] and "Stripe" in r["segments"][0]["text"]
    assert any(i["type"] == "task" and "Stripe" in i["title"] for i in r["items"])
    ov = (await client.get(f"/api/v1/workspaces/{wid}/overview")).json()
    assert ov["recent_meetings"][0]["title"] == "Auth planning"
    assert ov["needs_review"][0]["pending"] > 0
