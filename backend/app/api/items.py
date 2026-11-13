"""Review of AI-extracted items (decisions, features, ideas, issues, questions, key points, summary)."""

import uuid
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select

from app.api.meetings import get_meeting
from app.api.serialize import evidence_for, to_dict
from app.core import activity
from app.core.deps import Member, SessionDep, Viewer
from app.models import ITEM_MODELS, Meeting, Task

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["review"])

ReviewStatus = Literal["pending", "approved", "rejected", "edited"]

EDITABLE = {
    "summary": {"executive_summary", "objectives", "main_topics", "outcomes", "overall_status"},
    "key_point": {"topic", "summary", "category"},
    "decision": {"title", "detail", "reasoning", "finality", "people"},
    "idea": {"title", "description", "suggested_by", "rationale", "status"},
    "feature": {"title", "description", "purpose", "problem", "expected_behavior", "functional_reqs",
                "nonfunctional_reqs", "technical_notes", "dependencies", "module", "kind", "status", "people"},
    "issue": {"title", "description", "kind", "severity", "owner", "suggested_solution", "status"},
    "question": {"text", "asked_by", "answer", "answered_by", "answered", "follow_up"},
}
LIST_KEY = {"summary": "summary", "key_point": "key_points", "decision": "decisions", "idea": "ideas",
            "feature": "features", "issue": "issues", "question": "questions", "task": "tasks"}


class ItemPatch(BaseModel):
    review_status: ReviewStatus | None = None
    fields: dict[str, Any] = {}


class ItemRef(BaseModel):
    type: str
    id: uuid.UUID


class BulkReview(BaseModel):
    items: list[ItemRef]
    review_status: Literal["approved", "rejected", "pending"]


async def meeting_items(session, meeting_id: uuid.UUID) -> dict[str, Any]:
    out: dict[str, Any] = {k: [] for k in LIST_KEY.values()}
    out["summary"] = None
    ev = await evidence_for(session, [meeting_id])
    for typ, model in ITEM_MODELS.items():
        rows = (await session.scalars(
            select(model).where(model.meeting_id == meeting_id).order_by(model.created_at)
        )).all()
        for r in rows:
            d = to_dict(r)
            d["type"] = typ
            d["evidence"] = ev.get(str(r.id), [])
            if typ == "summary":
                out["summary"] = d  # latest run wins
            else:
                out[LIST_KEY[typ]].append(d)
    for k in ("key_points", "decisions", "ideas", "features", "issues", "questions", "tasks"):
        out[k].sort(key=lambda d: d["evidence"][0]["start_ms"] if d["evidence"] else 0)
    return out


@router.get("/meetings/{meeting_id}/items")
async def list_items(workspace_id: uuid.UUID, meeting_id: uuid.UUID, me: Viewer, session: SessionDep):
    await get_meeting(session, workspace_id, meeting_id)
    return await meeting_items(session, meeting_id)


async def _load_item(session, workspace_id: uuid.UUID, typ: str, item_id: uuid.UUID):
    model = ITEM_MODELS.get(typ)
    if model is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown item type")
    obj = await session.get(model, item_id)
    if obj is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Item not found")
    ws_id = obj.workspace_id if model is Task else (await session.get(Meeting, obj.meeting_id)).workspace_id
    if ws_id != workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Item not found")
    return obj


@router.patch("/items/{typ}/{item_id}")
async def update_item(
    workspace_id: uuid.UUID, typ: str, item_id: uuid.UUID, body: ItemPatch, me: Member, session: SessionDep
):
    if typ == "task":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Use the tasks API to edit tasks")
    obj = await _load_item(session, workspace_id, typ, item_id)
    bad = set(body.fields) - EDITABLE[typ]
    if bad:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Fields not editable: {', '.join(sorted(bad))}")
    changes = dict(body.fields)
    if changes and body.review_status is None:
        changes["review_status"] = "edited"
    elif body.review_status:
        changes["review_status"] = body.review_status
    if changes.get("review_status") in ("approved", "edited"):
        changes["needs_review"] = False
    elif changes.get("review_status") == "pending" and obj.review_reasons:
        changes["needs_review"] = True  # undoing a review brings back the AI's flag
    diff = activity.diff_and_apply(obj, changes)
    if diff:
        activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type=typ,
                     entity_id=obj.id, action="reviewed" if set(diff) <= {"review_status", "needs_review"} else "edited",
                     diff=diff)
    await session.commit()
    await session.refresh(obj)  # updated_at is set by the database on UPDATE; load it before serializing
    d = to_dict(obj)
    d["type"] = typ
    d["evidence"] = (await evidence_for(session, [obj.meeting_id], [obj.id])).get(str(obj.id), [])
    return d


@router.post("/items/bulk-review")
async def bulk_review(workspace_id: uuid.UUID, body: BulkReview, me: Member, session: SessionDep):
    n = 0
    for ref in body.items:
        obj = await _load_item(session, workspace_id, ref.type, ref.id)
        changes: dict[str, Any] = {"review_status": body.review_status}
        if body.review_status == "approved":
            changes["needs_review"] = False
            if ref.type == "task":
                changes["publication"] = "published"  # approving an AI task publishes it to the board
        elif body.review_status == "pending" and obj.review_reasons:
            changes["needs_review"] = True  # undoing a review brings back the AI's flag
        diff = activity.diff_and_apply(obj, changes)
        if diff:
            n += 1
            activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type=ref.type,
                         entity_id=obj.id, action="reviewed", diff=diff)
    await session.commit()
    return {"updated": n}
