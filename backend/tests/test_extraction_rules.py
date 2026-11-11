import uuid
from datetime import date, datetime

from app.pipeline.extract.assignees import Person, Roster, verify_assignment
from app.pipeline.extract.chunker import Line, windows
from app.pipeline.extract.deadlines import resolve_deadline
from app.pipeline.extract.schemas import EvidenceRef, WindowExtraction
from app.pipeline.extract.validate import check_evidence, parse_json_object
from app.pipeline.transcript_import import parse_transcript

# Wednesday 11 Nov 2026, 10:00
MEETING = datetime(2026, 11, 11, 10, 0)
M_ID, Y_ID, A_ID = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
ROSTER = Roster([
    Person(A_ID, "Ahmed"), Person(M_ID, "Mohamed", ["Mohammed", "Med"]), Person(Y_ID, "Youssef Alami"),
])


def lines(*rows) -> dict[str, Line]:
    out = {}
    for i, (speaker, text) in enumerate(rows, 1):
        ref = f"S{i:04d}"
        out[ref] = Line(ref, i * 5000, speaker or "Unknown Speaker", speaker is not None, text)
    return out


# ---------------- deadlines


def test_deadlines_relative_to_meeting_date():
    d = lambda t: resolve_deadline(t, MEETING)  # noqa: E731
    assert d("tomorrow").due == date(2026, 11, 12)
    assert d("by Friday").due == date(2026, 11, 13) and not d("by Friday").needs_confirmation
    assert d("end of the week").due == date(2026, 11, 13)
    assert d("today").due == date(2026, 11, 11)
    assert d("within two weeks").due == date(2026, 11, 25)
    assert d("in 3 days").due == date(2026, 11, 14)
    assert d("end of the month").due == date(2026, 11, 30)
    assert d("demain").due == date(2026, 11, 12)
    assert d("vendredi").due == date(2026, 11, 13)
    assert d("next Monday").due == date(2026, 11, 16) and d("next Monday").needs_confirmation
    assert d("Wednesday").needs_confirmation  # same weekday as the meeting
    nm = d("before the next meeting")
    assert nm.due is None and nm.needs_confirmation
    assert d("December 3rd").due == date(2026, 12, 3)
    assert d(None) is None


# ---------------- assignment verification (spec examples)


def test_direct_assignment_by_name():
    by = lines(("Ahmed", "Mohamed, can you handle the authentication API?"))
    r = verify_assignment(ROSTER, "Mohamed", "direct", "S0001", by)
    assert r.member_id == M_ID and r.assignment_type == "direct" and not r.reasons


def test_volunteer_is_the_speaker():
    by = lines(("Ahmed", "We need to improve the dashboard."), ("Mohamed", "I'll take care of it."))
    assert verify_assignment(ROSTER, "Mohamed", "volunteered", "S0002", by).member_id == M_ID
    # model wrongly says Ahmed volunteered → rejected
    bad = verify_assignment(ROSTER, "Ahmed", "volunteered", "S0002", by)
    assert bad.member_id is None and "assignee_unverified" in bad.reasons


def test_self_commit_and_first_name_and_alias():
    by = lines(("Ahmed", "I will send the report tomorrow."), ("Ahmed", "Youssef should finish the integration by Friday."),
               ("Ahmed", "Med, please review the PR."))
    assert verify_assignment(ROSTER, "Ahmed", "self_commit", "S0001", by).member_id == A_ID
    assert verify_assignment(ROSTER, "Youssef", "direct", "S0002", by).member_id == Y_ID
    assert verify_assignment(ROSTER, "Mohamed", "direct", "S0003", by).member_id == M_ID


def test_unknown_speaker_cannot_volunteer():
    by = lines((None, "I'll fix the login page."))
    r = verify_assignment(ROSTER, "Mohamed", "volunteered", "S0001", by)
    assert r.member_id is None and "assignee_unverified" in r.reasons


def test_mention_is_not_assignment():
    by = lines(("Ahmed", "The bug is in the payment module."))
    r = verify_assignment(ROSTER, "Mohamed", "direct", "S0001", by)
    assert r.member_id is None and "assignee_unverified" in r.reasons


def test_unknown_person_flagged_not_dropped():
    by = lines(("Ahmed", "Karim, can you call the client?"))
    r = verify_assignment(ROSTER, "Karim", "direct", "S0001", by)
    assert r.member_id is None and r.raw_name == "Karim" and r.reasons == ["assignee_not_in_workspace"]


def test_ambiguous_name():
    roster = Roster([Person(uuid.uuid4(), "Sara Idrissi"), Person(uuid.uuid4(), "Sara Benali")])
    assert roster.resolve("Sara").status == "ambiguous"
    assert roster.resolve("Sara Benali").status == "resolved"


# ---------------- evidence


def test_evidence_must_match_segment():
    by = lines(("Ahmed", "We should support Stripe subscriptions next quarter."))
    order = {k: i for i, k in enumerate(by)}
    ok = check_evidence([EvidenceRef(segment="S0001", quote="support Stripe subscriptions")], by, order)
    assert len(ok) == 1
    fabricated = check_evidence([EvidenceRef(segment="S0001", quote="we will use PayPal")], by, order)
    assert fabricated == []
    missing = check_evidence([EvidenceRef(segment="S0099", quote="anything")], by, order)
    assert missing == []


def test_parse_json_with_fences_and_prose():
    assert parse_json_object('Here you go:\n```json\n{"a": {"b": "}"}}\n```') == {"a": {"b": "}"}}


def test_lenient_schema_coercion():
    wx = WindowExtraction.model_validate({
        "tasks": [{"title": "X", "assignee_name": "unassigned", "priority": "HIGH", "confidence": 85,
                   "dependencies": "auth", "evidence": [{"segment": "[s0001]", "quote": "x"}]}],
        "features": [{"title": "F", "status": "Approved", "kind": "weird"}],
    })
    t = wx.tasks[0]
    assert t.assignee_name is None and t.priority == "high" and t.confidence == 0.85
    assert t.dependencies == ["auth"] and t.evidence[0].segment == "S0001"
    assert wx.features[0].status == "approved" and wx.features[0].kind == "new"


def test_windows_overlap_and_cover_everything():
    ls = [Line(f"S{i:04d}", i, "A", True, "word " * 50) for i in range(100)]
    ws = windows(ls, 1000)
    assert len(ws) > 1
    covered = {ln.ref for w in ws for ln in w}
    assert covered == {ln.ref for ln in ls}
    assert ws[0][-1].ref >= ws[1][0].ref  # overlap


def test_transcript_import_formats():
    segs = parse_transcript("[00:00:05] Ahmed: We need auth.\n00:01:10 Mohamed: I can do it.\nplain line continues")
    assert [(s.speaker, s.start_ms) for s in segs] == [("Ahmed", 5000), ("Mohamed", 70000)]
    assert segs[1].text.endswith("continues")
    vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Youssef>Hello team</v>\n\n00:00:05.000 --> 00:00:07.500\nAhmed: Hi\n"
    segs = parse_transcript(vtt)
    assert [(s.speaker, s.text, s.end_ms) for s in segs] == [("Youssef", "Hello team", 4000), ("Ahmed", "Hi", 7500)]
    segs = parse_transcript("Ahmed: one\nMohamed: two")
    assert [s.speaker for s in segs] == ["Ahmed", "Mohamed"]


def test_accepted_by_unknown_speaker_falls_back_to_named_request():
    by = lines(("Ahmed", "Mohamed, can you handle the authentication API?"), (None, "Sure, I will do it."))
    r = verify_assignment(ROSTER, "Mohamed", "accepted", "S0002", by)
    assert r.member_id == M_ID and r.assignment_type == "direct"
    # but an unrelated preceding line does not verify it
    by = lines(("Ahmed", "The API is slow."), (None, "Sure, I will do it."))
    assert verify_assignment(ROSTER, "Mohamed", "accepted", "S0002", by).member_id is None
