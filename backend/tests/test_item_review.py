import uuid

from app.models.extraction import Decision


async def _flagged_decision(client, session, wid: str) -> str:
    r = await client.post(f"/api/v1/workspaces/{wid}/meetings", json={"title": "Weekly product sync"})
    assert r.status_code == 201, r.text
    d = Decision(meeting_id=uuid.UUID(r.json()["id"]), title="Drop the old onboarding flow",
                 needs_review=True, review_reasons=["owner_inferred"])
    session.add(d)
    await session.flush()
    item_id = str(d.id)
    await session.commit()
    return item_id


async def _needs_review(client, wid: str, item_id: str) -> bool:
    meetings = (await client.get(f"/api/v1/workspaces/{wid}/meetings")).json()
    items = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{meetings[0]['id']}/items")).json()
    return next(i for i in items["decisions"] if i["id"] == item_id)["needs_review"]


async def test_undoing_an_approval_restores_the_ai_flag(client, session, ws):
    wid = ws["id"]
    item = await _flagged_decision(client, session, wid)

    r = await client.patch(f"/api/v1/workspaces/{wid}/items/decision/{item}", json={"review_status": "approved"})
    assert r.status_code == 200, r.text
    assert await _needs_review(client, wid, item) is False

    r = await client.patch(f"/api/v1/workspaces/{wid}/items/decision/{item}", json={"review_status": "pending"})
    assert r.status_code == 200, r.text
    assert await _needs_review(client, wid, item) is True


async def test_bulk_undo_restores_the_ai_flag(client, session, ws):
    wid = ws["id"]
    item = await _flagged_decision(client, session, wid)
    ref = [{"type": "decision", "id": item}]

    r = await client.post(f"/api/v1/workspaces/{wid}/items/bulk-review", json={"items": ref, "review_status": "approved"})
    assert r.status_code == 200, r.text
    assert await _needs_review(client, wid, item) is False

    r = await client.post(f"/api/v1/workspaces/{wid}/items/bulk-review", json={"items": ref, "review_status": "pending"})
    assert r.status_code == 200, r.text
    assert await _needs_review(client, wid, item) is True


async def test_pending_counts_skip_the_summary_nobody_can_review(client, session, ws):
    from app.models.extraction import MeetingSummary

    wid = ws["id"]
    await _flagged_decision(client, session, wid)
    mid = (await client.get(f"/api/v1/workspaces/{wid}/meetings")).json()[0]["id"]
    session.add(MeetingSummary(meeting_id=uuid.UUID(mid), executive_summary="We agreed to drop the old flow."))
    await session.commit()

    assert (await client.get(f"/api/v1/workspaces/{wid}/meetings")).json()[0]["pending_review"] == 1
    overview = (await client.get(f"/api/v1/workspaces/{wid}/overview")).json()
    assert overview["needs_review"] == [{"meeting_id": mid, "pending": 1, "title": "Weekly product sync"}]
