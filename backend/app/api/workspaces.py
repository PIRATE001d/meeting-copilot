import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select

from app.core import activity
from app.core.deps import Admin, CurrentUser, Member, SessionDep, Viewer
from app.models import Project, User, Workspace, WorkspaceMember
from app.schemas.identity import (
    MemberIn,
    MemberOut,
    MemberPatch,
    ProjectIn,
    ProjectOut,
    ProjectPatch,
    WorkspaceIn,
    WorkspaceOut,
    WorkspaceWithRole,
)

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


@router.get("", response_model=list[WorkspaceWithRole])
async def list_workspaces(user: CurrentUser, session: SessionDep):
    rows = await session.execute(
        select(Workspace, WorkspaceMember)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == user.id)
        .order_by(Workspace.created_at)
    )
    return [
        WorkspaceWithRole(id=w.id, name=w.name, timezone=w.timezone, bot_name=w.bot_name,
                          calendar_auto_join=w.calendar_auto_join, role=m.role, member_id=m.id)
        for w, m in rows.all()
    ]


@router.post("", response_model=WorkspaceWithRole, status_code=201)
async def create_workspace(body: WorkspaceIn, user: CurrentUser, session: SessionDep):
    ws = Workspace(name=body.name.strip(), timezone=body.timezone)
    session.add(ws)
    await session.flush()
    m = WorkspaceMember(
        workspace_id=ws.id, user_id=user.id, display_name=user.name, email=user.email, role="owner",
        aliases=[],
    )
    session.add(m)
    await session.commit()
    return WorkspaceWithRole(id=ws.id, name=ws.name, timezone=ws.timezone, role="owner", member_id=m.id)


@router.get("/{workspace_id}", response_model=WorkspaceOut)
async def get_workspace(workspace_id: uuid.UUID, me: Viewer, session: SessionDep):
    return await session.get(Workspace, workspace_id)


@router.patch("/{workspace_id}", response_model=WorkspaceOut)
async def update_workspace(workspace_id: uuid.UUID, body: WorkspaceIn, me: Admin, session: SessionDep):
    ws = await session.get(Workspace, workspace_id)
    ws.name, ws.timezone = body.name.strip(), body.timezone
    ws.bot_name = (body.bot_name or "").strip() or None
    if body.calendar_auto_join is not None:
        ws.calendar_auto_join = body.calendar_auto_join
    await session.commit()
    return ws


# ---------- members ----------


@router.get("/{workspace_id}/members", response_model=list[MemberOut])
async def list_members(workspace_id: uuid.UUID, me: Viewer, session: SessionDep):
    res = await session.scalars(
        select(WorkspaceMember)
        .where(WorkspaceMember.workspace_id == workspace_id)
        .order_by(WorkspaceMember.display_name)
    )
    return res.all()


def _clean_aliases(aliases: list[str]) -> list[str]:
    seen, out = set(), []
    for a in aliases:
        a = a.strip()
        if a and a.lower() not in seen:
            seen.add(a.lower())
            out.append(a)
    return out


@router.post("/{workspace_id}/members", response_model=MemberOut, status_code=201)
async def add_member(workspace_id: uuid.UUID, body: MemberIn, me: Admin, session: SessionDep):
    if body.role == "owner" and me.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only owners can add owners")
    user_id = None
    email = body.email.lower() if body.email else None
    if email:
        if await session.scalar(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == workspace_id, func.lower(WorkspaceMember.email) == email
            )
        ):
            raise HTTPException(status.HTTP_409_CONFLICT, "A member with this email already exists")
        user = await session.scalar(select(User).where(func.lower(User.email) == email))
        user_id = user.id if user else None
    m = WorkspaceMember(
        workspace_id=workspace_id, user_id=user_id, display_name=body.display_name.strip(), email=email,
        role=body.role, aliases=_clean_aliases(body.aliases),
    )
    session.add(m)
    await session.flush()
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="member",
                 entity_id=m.id, action="created")
    await session.commit()
    return m


async def _owner_count(session, workspace_id) -> int:
    return await session.scalar(
        select(func.count()).where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.role == "owner")
    )


async def _get_member(session, workspace_id, member_id) -> WorkspaceMember:
    m = await session.get(WorkspaceMember, member_id)
    if m is None or m.workspace_id != workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Member not found")
    return m


@router.patch("/{workspace_id}/members/{member_id}", response_model=MemberOut)
async def update_member(
    workspace_id: uuid.UUID, member_id: uuid.UUID, body: MemberPatch, me: Viewer, session: SessionDep
):
    m = await _get_member(session, workspace_id, member_id)
    changes = body.model_dump(exclude_unset=True)
    is_self = m.id == me.id
    if not is_self and me.role not in ("owner", "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Requires admin role")
    if "role" in changes:
        if me.role not in ("owner", "admin"):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Requires admin role")
        if (changes["role"] == "owner" or m.role == "owner") and me.role != "owner":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only owners can change owner roles")
        if m.role == "owner" and changes["role"] != "owner" and await _owner_count(session, workspace_id) <= 1:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "A workspace needs at least one owner")
    if "aliases" in changes:
        changes["aliases"] = _clean_aliases(changes["aliases"] or [])
    if changes.get("email"):
        changes["email"] = changes["email"].lower()
    diff = activity.diff_and_apply(m, changes)
    if diff:
        activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="member",
                     entity_id=m.id, action="updated", diff=diff)
    await session.commit()
    return m


@router.delete("/{workspace_id}/members/{member_id}", status_code=204)
async def remove_member(workspace_id: uuid.UUID, member_id: uuid.UUID, me: Admin, session: SessionDep):
    m = await _get_member(session, workspace_id, member_id)
    if m.role == "owner":
        if me.role != "owner":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only owners can remove owners")
        if await _owner_count(session, workspace_id) <= 1:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "A workspace needs at least one owner")
    await session.delete(m)
    activity.log(session, workspace_id=workspace_id, actor_user_id=me.user_id, entity_type="member",
                 entity_id=m.id, action="deleted")
    await session.commit()


# ---------- projects ----------


@router.get("/{workspace_id}/projects", response_model=list[ProjectOut])
async def list_projects(workspace_id: uuid.UUID, me: Viewer, session: SessionDep):
    res = await session.scalars(
        select(Project).where(Project.workspace_id == workspace_id).order_by(Project.name)
    )
    return res.all()


@router.post("/{workspace_id}/projects", response_model=ProjectOut, status_code=201)
async def create_project(workspace_id: uuid.UUID, body: ProjectIn, me: Member, session: SessionDep):
    p = Project(workspace_id=workspace_id, name=body.name.strip(), description=body.description)
    session.add(p)
    await session.commit()
    return p


@router.patch("/{workspace_id}/projects/{project_id}", response_model=ProjectOut)
async def update_project(
    workspace_id: uuid.UUID, project_id: uuid.UUID, body: ProjectPatch, me: Member, session: SessionDep
):
    p = await session.get(Project, project_id)
    if p is None or p.workspace_id != workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    activity.diff_and_apply(p, body.model_dump(exclude_unset=True))
    await session.commit()
    return p


@router.delete("/{workspace_id}/projects/{project_id}", status_code=204)
async def delete_project(workspace_id: uuid.UUID, project_id: uuid.UUID, me: Admin, session: SessionDep):
    p = await session.get(Project, project_id)
    if p is None or p.workspace_id != workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    await session.delete(p)
    await session.commit()
