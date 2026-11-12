import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.identity import ORM


class ParticipantIn(BaseModel):
    id: uuid.UUID | None = None  # keep an existing participant (preserves speaker mappings)
    display_name: str = Field(min_length=1, max_length=200)
    member_id: uuid.UUID | None = None
    aliases: list[str] = []


class ParticipantOut(ORM):
    id: uuid.UUID
    display_name: str
    member_id: uuid.UUID | None
    aliases: list[str]


class MeetingIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    project_id: uuid.UUID | None = None
    scheduled_at: datetime | None = None
    timezone: str | None = None
    language_hint: str | None = Field(default=None, max_length=16)
    participants: list[ParticipantIn] = []


class MeetingPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    project_id: uuid.UUID | None = None
    scheduled_at: datetime | None = None
    timezone: str | None = None
    language_hint: str | None = None


class MeetingOut(ORM):
    id: uuid.UUID
    workspace_id: uuid.UUID
    project_id: uuid.UUID | None
    title: str
    scheduled_at: datetime | None
    started_at: datetime | None
    timezone: str
    language_hint: str | None
    status: str
    processing_stage: str | None
    processing_progress: float
    error: str | None
    duration_s: float | None
    meet_url: str | None = None
    bot_name: str | None = None
    bot_status: str | None = None
    bot_error: str | None = None
    created_at: datetime
    participants: list[ParticipantOut] = []


class MeetingListItem(ORM):
    id: uuid.UUID
    title: str
    project_id: uuid.UUID | None
    scheduled_at: datetime | None
    status: str
    processing_stage: str | None
    duration_s: float | None
    bot_status: str | None = None
    created_at: datetime
    task_count: int = 0
    pending_review: int = 0


class StatusOut(BaseModel):
    status: str
    processing_stage: str | None
    processing_progress: float
    error: str | None


class SpeakerOut(ORM):
    id: uuid.UUID
    label: str
    participant_id: uuid.UUID | None
    suggested_participant_id: uuid.UUID | None
    suggestion_reason: str | None
    confirmed: bool


class SpeakerPatch(BaseModel):
    participant_id: uuid.UUID | None = None
    accept_suggestion: bool = False


class SegmentOut(ORM):
    id: uuid.UUID
    idx: int
    speaker_id: uuid.UUID | None
    start_ms: int
    end_ms: int
    text: str
    language: str | None
    confidence: float | None
    edited: bool


class SegmentPatch(BaseModel):
    text: str = Field(min_length=1)


class TranscriptOut(BaseModel):
    speakers: list[SpeakerOut]
    segments: list[SegmentOut]
    has_audio: bool


class TranscriptImportIn(BaseModel):
    text: str = Field(min_length=1)
