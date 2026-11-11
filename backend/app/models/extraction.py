"""AI-extracted meeting knowledge. Every item references its meeting and has Evidence rows
pointing at the transcript segments that support it."""

import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import ReviewMixin, TimestampMixin, uuid_pk


class ExtractionRun(Base):
    __tablename__ = "extraction_runs"
    id: Mapped[uuid.UUID] = uuid_pk()
    meeting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    model: Mapped[str] = mapped_column(String(200))
    prompt_version: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), default="running")  # running | done | failed
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0)
    llm_calls: Mapped[int] = mapped_column(Integer, default=0)
    dropped_items: Mapped[list] = mapped_column(JSON, default=list)  # items rejected by validation
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class _ItemBase(ReviewMixin, TimestampMixin):
    id: Mapped[uuid.UUID] = uuid_pk()
    meeting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    run_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("extraction_runs.id", ondelete="SET NULL"), nullable=True
    )


class MeetingSummary(_ItemBase, Base):
    __tablename__ = "meeting_summaries"
    executive_summary: Mapped[str] = mapped_column(Text, default="")
    objectives: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    main_topics: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    outcomes: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    overall_status: Mapped[str] = mapped_column(Text, default="")


class KeyPoint(_ItemBase, Base):
    __tablename__ = "key_points"
    topic: Mapped[str] = mapped_column(String(300))
    summary: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(32), default="general")


class Decision(_ItemBase, Base):
    __tablename__ = "decisions"
    title: Mapped[str] = mapped_column(String(300))
    detail: Mapped[str] = mapped_column(Text, default="")
    reasoning: Mapped[str] = mapped_column(Text, default="")
    finality: Mapped[str] = mapped_column(String(16), default="final")  # final | provisional
    people: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)


class Idea(_ItemBase, Base):
    __tablename__ = "ideas"
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")
    suggested_by: Mapped[str | None] = mapped_column(String(200), nullable=True)
    rationale: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(24), default="proposed")


class Feature(_ItemBase, Base):
    __tablename__ = "features"
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")
    purpose: Mapped[str] = mapped_column(Text, default="")
    problem: Mapped[str] = mapped_column(Text, default="")
    expected_behavior: Mapped[str] = mapped_column(Text, default="")
    functional_reqs: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    nonfunctional_reqs: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    technical_notes: Mapped[str] = mapped_column(Text, default="")
    dependencies: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    module: Mapped[str | None] = mapped_column(String(120), nullable=True)
    kind: Mapped[str] = mapped_column(String(24), default="new")
    status: Mapped[str] = mapped_column(String(24), default="proposed")
    people: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)


class Issue(_ItemBase, Base):
    __tablename__ = "issues"
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(24), default="technical")
    severity: Mapped[str | None] = mapped_column(String(16), nullable=True)
    owner: Mapped[str | None] = mapped_column(String(200), nullable=True)
    suggested_solution: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(24), default="open")


class Question(_ItemBase, Base):
    __tablename__ = "questions"
    text: Mapped[str] = mapped_column(Text)
    asked_by: Mapped[str | None] = mapped_column(String(200), nullable=True)
    answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    answered_by: Mapped[str | None] = mapped_column(String(200), nullable=True)
    answered: Mapped[bool] = mapped_column(default=False)
    follow_up: Mapped[bool] = mapped_column(default=False)


class Evidence(Base):
    __tablename__ = "evidence"
    __table_args__ = (Index("ix_evidence_item", "item_type", "item_id"),)
    id: Mapped[uuid.UUID] = uuid_pk()
    meeting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    item_type: Mapped[str] = mapped_column(String(24))
    item_id: Mapped[uuid.UUID] = mapped_column()
    segment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("transcript_segments.id", ondelete="CASCADE"), index=True
    )
    quote: Mapped[str] = mapped_column(Text, default="")
    role: Mapped[str] = mapped_column(String(24), default="support")  # support | assignment | deadline
