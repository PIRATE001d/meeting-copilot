import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ActivityLog


def _jsonable(v: Any) -> Any:
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, date | datetime):
        return v.isoformat()
    if isinstance(v, list | tuple):
        return [_jsonable(x) for x in v]
    return v


def diff_and_apply(obj: Any, changes: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Apply `changes` to `obj`; return {field: {"from": old, "to": new}} for fields that changed."""
    diff: dict[str, dict[str, Any]] = {}
    for field, new in changes.items():
        old = getattr(obj, field)
        if old != new:
            diff[field] = {"from": _jsonable(old), "to": _jsonable(new)}
            setattr(obj, field, new)
    return diff


def log(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    actor_user_id: uuid.UUID | None,
    entity_type: str,
    entity_id: uuid.UUID,
    action: str,
    diff: dict | None = None,
) -> None:
    session.add(
        ActivityLog(
            workspace_id=workspace_id,
            actor_user_id=actor_user_id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            diff=diff or {},
        )
    )
