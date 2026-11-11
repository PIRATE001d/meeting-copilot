import uuid
from datetime import date

from sqlalchemy import Date, ForeignKey, Index, String, Text
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import ReviewMixin, TimestampMixin, uuid_pk

TASK_STATUSES = ("todo", "in_progress", "in_review", "blocked", "done")
PRIORITIES = ("critical", "high", "medium", "low")
ASSIGNMENT_TYPES = ("direct", "volunteered", "accepted", "self_commit")


class Task(ReviewMixin, TimestampMixin, Base):
    __tablename__ = "tasks"
    __table_args__ = (
        Index("ix_tasks_ws_status", "workspace_id", "status"),
        Index("ix_tasks_ws_publication", "workspace_id", "publication"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True
    )
    meeting_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("meetings.id", ondelete="SET NULL"), nullable=True, index=True
    )
    run_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("extraction_runs.id", ondelete="SET NULL"), nullable=True
    )
    feature_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("features.id", ondelete="SET NULL"), nullable=True
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")

    assignee_member_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("workspace_members.id", ondelete="SET NULL"), nullable=True, index=True
    )
    assignee_raw_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    assignment_type: Mapped[str | None] = mapped_column(String(16), nullable=True)

    due_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    due_raw_text: Mapped[str | None] = mapped_column(String(200), nullable=True)
    due_needs_confirmation: Mapped[bool] = mapped_column(default=False)

    priority: Mapped[str | None] = mapped_column(String(16), nullable=True)
    priority_source: Mapped[str | None] = mapped_column(String(16), nullable=True)  # stated | ai_suggested

    status: Mapped[str] = mapped_column(String(16), default="todo")
    publication: Mapped[str] = mapped_column(String(16), default="published")  # draft | published
    source: Mapped[str] = mapped_column(String(16), default="manual")  # ai | manual
    related_feature: Mapped[str | None] = mapped_column(String(300), nullable=True)
    dependencies: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    blockers: Mapped[str] = mapped_column(Text, default="")
    position: Mapped[float] = mapped_column(default=0.0)  # ordering inside a Kanban column


class TaskComment(TimestampMixin, Base):
    __tablename__ = "task_comments"
    id: Mapped[uuid.UUID] = uuid_pk()
    task_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    author_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    body: Mapped[str] = mapped_column(Text)
