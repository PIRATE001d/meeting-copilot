import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.serialize import evidence_for, to_dict
from app.core import activity
from app.core.deps import Member, SessionDep, Viewer
from app.models import ActivityLog, Meeting, Project, Task, TaskComment, User, WorkspaceMember

router = APIRouter(prefix="/workspaces/{workspace_id}/tasks", tags=["tasks"])

Status = Literal["todo", "in_progress", "in_review", "blocked", "done"]
Priority = Literal["critical", "high", "medium", "low"]


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    description: str = ""
    project_id: uuid.UUID | None = None
    meeting_id: uuid.UUID | None = None
    assignee_member_id: uuid.UUID | None = None
    due_date: date | None = None
    priority: Priority | None = None
    status: Status = "todo"
    related_feature: str | None = None
    dependencies: list[str] = []
    blockers: str = ""


class TaskPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = None
    project_id: uuid.UUID | None = None
    assignee_member_id: uuid.UUID | None = None
    due_date: date | None = None
    due_needs_confirmation: bool | None = None
    priority: Priority | None = None
    status: Status | None = None
    related_feature: str | None = None
    dependencies: list[str] | None = None
    blockers: str | None = None
    position: float | None = None
    review_status: Literal["pending", "approved", "rejected", "edited"] | None = None


class PublishIn(BaseModel):
    ids: list[uuid.UUID]


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=10000)


async def _validate_refs(session, workspace_id, project_id=None, member_id=None, meeting_id=None):
    if project_id:
        p = await session.get(Project, project_id)
        if p is None or p.workspace_id != workspace_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown project")
    if member_id:
        m = await session.get(WorkspaceMember, member_id)
        if m is None or m.workspace_id != workspace_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown assignee")
    if meeting_id:
        m = await session.get(Meeting, meeting_id)
        if m is None or m.workspace_id != workspace_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown meeting")


async def _get_task(session, workspace_id, task_id) -> Task:
    t = await session.get(Task, task_id)
    if t is None or t.workspace_id != workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    return t


async def _serialize(session, tasks: list[Task]) -> list[dict]:
    meeting_ids = list({t.meeting_id for t in tasks if t.meeting_id})
    ev = await evidence_for(session, meeting_ids, [t.id for t in tasks]) if meeting_ids else {}
    titles = dict((await session.execute(select(Meeting.id, Meeting.title).where(Meeting.id.in_(meeting_ids)))).all()) if meeting_ids else {}
    counts = dict((await session.execute(
        select(TaskComment.task_id, func.count()).where(TaskComment.task_id.in_([t.id for t in tasks])).group_by(TaskComment.task_id)
    )).all()) if tasks else {}
    out = []
    for t in tasks:
        d = to_dict(t)
        d["evidence"] = ev.get(str(t.id), [])
        d["meeting_title"] = titles.get(t.meeting_id)
        d["comment_count"] = counts.get(t.id, 0)
        out.append(d)
    return out


@router.get("")
async def list_tasks(
    workspace_id: uuid.UUID, me: Viewer, session: SessionDep,
    publication: Literal["draft", "published", "all"] = "published",
    status_: Status | None = Query(None, alias="status"),
    assignee: uuid.UUID | None = None,
    mine: bool = False,
    unassigned: bool = False,
    project_id: uuid.UUID | None = None,
    meeting_id: uuid.UUID | None = None,
    source: Literal["ai", "manual"] | None = None,
    priority: Priority | None = None,
    due_from: date | None = None,
    due_to: date | None = None,
):
    q = select(Task).where(Task.workspace_id == workspace_id)
    if publication != "all":
        q = q.where(Task.publication == publication)
    if publication == "published":
        q = q.where(Task.review_status != "rejected")
    if status_:
        q = q.where(Task.status == status_)
    if mine:
        q = q.where(Task.assignee_member_id == me.id)
    elif assignee:
        q = q.where(Task.assignee_member_id == assignee)
    if unassigned:
        q = q.where(Task.assignee_member_id.is_(None))
    if project_id:
        q = q.where(Task.project_id == project_id)
    if meeting_id:
        q = q.where(Task.meeting_id == meeting_id)
    if source:
        q = q.where(Task.source == source)
    if priority:
        q = q.where(Task.priority == priority)
    if due_from:
        q = q.where(Task.due_date >= due_from)
    if due_to:
        q = q.where(Task.due_date <= due_to)
    tasks = (await session.scalars(q.order_by(Task.position, Task.created_at).limit(1000))).all()
    return await _serialize(session, list(tasks))


@router.post("", status_code=201)
async def create_task(workspace_id: uuid.UUID, body: TaskIn, me: Member, session: SessionDep):
    await _validate_refs(session, workspace_id, body.project_id, body.assignee_member_id, body.meeting_id)
    t = Task(
        workspace_id=workspace_id, created_by=me.user_id, source="manual", publication="published",
        review_status="approved", ai_generated=False, review_reasons=[],
        **body.model_dump(),
    )
    session.add(t)
    await session.flush()
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="task",
                 entity_id=t.id, action="created")
    await session.commit()
    return (await _serialize(session, [t]))[0]


@router.get("/{task_id}")
async def get_task(workspace_id: uuid.UUID, task_id: uuid.UUID, me: Viewer, session: SessionDep):
    return (await _serialize(session, [await _get_task(session, workspace_id, task_id)]))[0]


@router.patch("/{task_id}")
async def update_task(workspace_id: uuid.UUID, task_id: uuid.UUID, body: TaskPatch, me: Member, session: SessionDep):
    t = await _get_task(session, workspace_id, task_id)
    changes = body.model_dump(exclude_unset=True)
    await _validate_refs(session, workspace_id, changes.get("project_id"), changes.get("assignee_member_id"))
    if "assignee_member_id" in changes:
        changes["assignee_raw_name"] = None
        if changes["assignee_member_id"]:
            changes["assignment_type"] = t.assignment_type or "direct"
        changes["review_reasons"] = [r for r in t.review_reasons if not r.startswith("assignee_")]
    if "due_date" in changes and "due_needs_confirmation" not in changes:
        changes["due_needs_confirmation"] = False
        changes["review_reasons"] = [r for r in changes.get("review_reasons", t.review_reasons) if not r.startswith("deadline_")]
    if "priority" in changes:
        changes["priority_source"] = "stated" if t.source == "manual" else "human"
    content_edit = set(changes) - {"position", "status", "review_status"}
    if t.publication == "draft" and content_edit and "review_status" not in changes:
        changes["review_status"] = "edited"
    if "review_reasons" in changes:
        changes["needs_review"] = bool(changes["review_reasons"])
    diff = activity.diff_and_apply(t, changes)
    meaningful = {k: v for k, v in diff.items() if k not in ("position",)}
    if meaningful:
        activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="task",
                     entity_id=t.id, action="status_changed" if set(meaningful) == {"status"} else "updated",
                     diff=meaningful)
    await session.commit()
    await session.refresh(t)
    return (await _serialize(session, [t]))[0]


@router.delete("/{task_id}", status_code=204)
async def delete_task(workspace_id: uuid.UUID, task_id: uuid.UUID, me: Member, session: SessionDep):
    t = await _get_task(session, workspace_id, task_id)
    await session.delete(t)
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="task",
                 entity_id=task_id, action="deleted", diff={"title": {"from": t.title, "to": None}})
    await session.commit()


@router.post("/publish")
async def publish(workspace_id: uuid.UUID, body: PublishIn, me: Member, session: SessionDep):
    n = 0
    for tid in body.ids:
        t = await _get_task(session, workspace_id, tid)
        if t.publication == "published":
            continue
        diff = activity.diff_and_apply(t, {"publication": "published", "review_status": "approved" if t.review_status == "pending" else t.review_status})
        activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="task",
                     entity_id=t.id, action="published", diff=diff)
        n += 1
    await session.commit()
    return {"published": n}


@router.get("/{task_id}/comments")
async def list_comments(workspace_id: uuid.UUID, task_id: uuid.UUID, me: Viewer, session: SessionDep):
    await _get_task(session, workspace_id, task_id)
    rows = (await session.execute(
        select(TaskComment, User.name).outerjoin(User, User.id == TaskComment.author_user_id)
        .where(TaskComment.task_id == task_id).order_by(TaskComment.created_at)
    )).all()
    return [{**to_dict(c), "author_name": name} for c, name in rows]


@router.post("/{task_id}/comments", status_code=201)
async def add_comment(workspace_id: uuid.UUID, task_id: uuid.UUID, body: CommentIn, me: Member, session: SessionDep):
    await _get_task(session, workspace_id, task_id)
    c = TaskComment(task_id=task_id, author_user_id=me.user_id, body=body.body.strip())
    session.add(c)
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="task",
                 entity_id=task_id, action="commented")
    await session.commit()
    user = await session.get(User, me.user_id) if me.user_id else None
    return {**to_dict(c), "author_name": user.name if user else None}


@router.get("/{task_id}/history")
async def history(workspace_id: uuid.UUID, task_id: uuid.UUID, me: Viewer, session: SessionDep):
    await _get_task(session, workspace_id, task_id)
    rows = (await session.execute(
        select(ActivityLog, User.name).outerjoin(User, User.id == ActivityLog.actor_user_id)
        .where(ActivityLog.entity_type == "task", ActivityLog.entity_id == task_id)
        .order_by(ActivityLog.created_at)
    )).all()
    return [{**to_dict(a), "actor_name": name} for a, name in rows]
