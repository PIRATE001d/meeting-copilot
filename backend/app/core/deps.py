import uuid
from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Path, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.security import decode_access_token
from app.models import ROLE_RANK, User, WorkspaceMember

ACCESS_COOKIE = "mc_access"
REFRESH_COOKIE = "mc_refresh"

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _token_from_request(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return request.cookies.get(ACCESS_COOKIE)


async def get_current_user(request: Request, session: SessionDep) -> User:
    token = _token_from_request(request)
    user_id = decode_access_token(token) if token else None
    if user_id is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_member(min_role: str = "viewer") -> Callable:
    """Dependency: the current user must belong to the workspace in the path with at least `min_role`."""

    async def dep(
        session: SessionDep,
        user: CurrentUser,
        workspace_id: Annotated[uuid.UUID, Path()],
    ) -> WorkspaceMember:
        member = await session.scalar(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user.id
            )
        )
        if member is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Workspace not found")
        if ROLE_RANK[member.role] < ROLE_RANK[min_role]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Requires {min_role} role")
        return member

    return dep


Viewer = Annotated[WorkspaceMember, Depends(require_member("viewer"))]
Member = Annotated[WorkspaceMember, Depends(require_member("member"))]
Admin = Annotated[WorkspaceMember, Depends(require_member("admin"))]
