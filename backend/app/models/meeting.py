import uuid
from datetime import datetime

from sqlalchemy import JSON, Computed, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import ARRAY, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import TimestampMixin, uuid_pk

MEETING_STATUSES = ("draft", "recording", "processing", "ready", "failed")
BOT_ACTIVE = ("queued", "launching", "joining", "waiting_admission", "in_call", "leaving")
PROCESSING_STAGES = ("queued", "ingest", "transcribe", "diarize", "speakers", "extract", "done")


class Meeting(TimestampMixin, Base):
    __tablename__ = "meetings"
    __table_args__ = (UniqueConstraint("calendar_event_key", name="uq_meetings_calendar_event_key"),)
    id: Mapped[uuid.UUID] = uuid_pk()
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(300))
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    language_hint: Mapped[str | None] = mapped_column(String(16), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="draft", index=True)
    processing_stage: Mapped[str | None] = mapped_column(String(16), nullable=True)
    processing_progress: Mapped[float] = mapped_column(Float, default=0.0)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    duration_s: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Notetaker bot (joins the call as a participant)
    meet_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    bot_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    bot_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    bot_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Set when calendar auto-join created the meeting: "<event UID>|<occurrence>". Unique, so two
    # bot workers polling the same calendar can't both send a bot to one occurrence.
    calendar_event_key: Mapped[str | None] = mapped_column(String(600), nullable=True)

    participants: Mapped[list["MeetingParticipant"]] = relationship(
        back_populates="meeting", cascade="all, delete-orphan"
    )


class MeetingParticipant(Base):
    __tablename__ = "meeting_participants"
    id: Mapped[uuid.UUID] = uuid_pk()
    meeting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    member_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("workspace_members.id", ondelete="SET NULL"), nullable=True
    )
    display_name: Mapped[str] = mapped_column(String(200))
    aliases: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    meeting: Mapped[Meeting] = relationship(back_populates="participants")


class Recording(TimestampMixin, Base):
    __tablename__ = "recordings"
    id: Mapped[uuid.UUID] = uuid_pk()
    meeting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    original_key: Mapped[str] = mapped_column(String(500))
    normalized_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    filename: Mapped[str] = mapped_column(String(300))
    mime: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    duration_s: Mapped[float | None] = mapped_column(Float, nullable=True)
    source: Mapped[str] = mapped_column(String(16), default="upload")  # upload | live_mic | bot
    # Live captions seen by the bot: [{"speaker", "text", "start_ms", "end_ms"}], relative to audio start
    captions: Mapped[list | None] = mapped_column(JSON, nullable=True)
    call_participants: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # Committed live segments [{"start_ms", "end_ms", "text", "speaker"?, "confidence"?}]. Set when
    # the live engine was reliable: the pipeline uses them instead of re-transcribing.
    live_segments: Mapped[list | None] = mapped_column(JSON, nullable=True)


class Speaker(Base):
    __tablename__ = "speakers"
    id: Mapped[uuid.UUID] = uuid_pk()
    meeting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    label: Mapped[str] = mapped_column(String(64))  # diarization label, e.g. SPEAKER_00
    participant_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("meeting_participants.id", ondelete="SET NULL"), nullable=True
    )
    # AI suggestion, never applied without user confirmation
    suggested_participant_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("meeting_participants.id", ondelete="SET NULL"), nullable=True
    )
    suggestion_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    suggestion_segment_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    confirmed: Mapped[bool] = mapped_column(default=False)


class TranscriptSegment(Base):
    __tablename__ = "transcript_segments"
    __table_args__ = (
        Index("ix_segments_meeting_idx", "meeting_id", "idx"),
        Index("ix_segments_tsv", "tsv", postgresql_using="gin"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    meeting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"))
    idx: Mapped[int] = mapped_column(Integer)
    speaker_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("speakers.id", ondelete="SET NULL"), nullable=True
    )
    start_ms: Mapped[int] = mapped_column(Integer)
    end_ms: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(String(16), nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    edited: Mapped[bool] = mapped_column(default=False)
    tsv = mapped_column(TSVECTOR, Computed("to_tsvector('simple', text)", persisted=True))

    @property
    def ref(self) -> str:
        return f"S{self.idx + 1:04d}"
