from app.models.extraction import (
    Decision,
    Evidence,
    ExtractionRun,
    Feature,
    Idea,
    Issue,
    KeyPoint,
    MeetingSummary,
    Question,
)
from app.models.identity import (
    ROLE_RANK,
    ROLES,
    ActivityLog,
    Project,
    RefreshToken,
    User,
    Workspace,
    WorkspaceMember,
)
from app.models.meeting import BOT_ACTIVE, Meeting, MeetingParticipant, Recording, Speaker, TranscriptSegment
from app.models.task import Task, TaskComment

# Reviewable item types, keyed by the name used in API paths and Evidence.item_type.
ITEM_MODELS = {
    "summary": MeetingSummary,
    "key_point": KeyPoint,
    "decision": Decision,
    "idea": Idea,
    "feature": Feature,
    "issue": Issue,
    "question": Question,
    "task": Task,
}
# What a reviewer can approve or reject; the summary has no review controls, so it never counts as pending.
REVIEWABLE_MODELS = {k: v for k, v in ITEM_MODELS.items() if k != "summary"}

__all__ = [
    "BOT_ACTIVE", "ITEM_MODELS", "REVIEWABLE_MODELS", "ROLES", "ROLE_RANK", "ActivityLog", "Decision", "Evidence", "ExtractionRun",
    "Feature", "Idea", "Issue", "KeyPoint", "Meeting", "MeetingParticipant", "MeetingSummary",
    "Project", "Question", "Recording", "RefreshToken", "Speaker", "Task", "TaskComment",
    "TranscriptSegment", "User", "Workspace", "WorkspaceMember",
]
