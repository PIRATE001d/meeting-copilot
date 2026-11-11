"""Schemas for what the LLM must return. Parsing is lenient about types (models vary),
strict about structure. Every item carries evidence pointing at transcript segment refs (S0001)."""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _enum(value: Any, allowed: tuple[str, ...], default: str | None) -> str | None:
    if value is None:
        return default
    v = str(value).strip().lower().replace(" ", "_").replace("-", "_")
    return v if v in allowed else default


def _str_list(v: Any) -> list[str]:
    if v is None:
        return []
    if isinstance(v, str):
        return [v] if v.strip() else []
    return [str(x).strip() for x in v if x is not None and str(x).strip()]


class Lenient(BaseModel):
    model_config = ConfigDict(extra="ignore")


class EvidenceRef(Lenient):
    segment: str
    quote: str = ""

    @field_validator("segment", mode="before")
    @classmethod
    def _seg(cls, v):
        return str(v).strip().strip("[]").upper()


class _Item(Lenient):
    evidence: list[EvidenceRef] = []
    confidence: float = 0.7
    ambiguity: str | None = None  # model-reported uncertainty → shown to reviewers

    @field_validator("confidence", mode="before")
    @classmethod
    def _conf(cls, v):
        try:
            f = float(v)
        except (TypeError, ValueError):
            return 0.5
        return max(0.0, min(1.0, f / 100 if f > 1 else f))

    @field_validator("ambiguity", mode="before")
    @classmethod
    def _amb(cls, v):
        if v in (None, "", False) or str(v).strip().lower() in ("none", "null", "n/a"):
            return None
        return str(v)


class TaskX(_Item):
    title: str
    description: str = ""
    assignee_name: str | None = None
    assignment_type: str | None = None
    assignment_segment: str | None = None
    due_text: str | None = None
    priority: str | None = None
    priority_basis: str | None = None  # stated | inferred
    related_feature: str | None = None
    dependencies: list[str] = []
    blockers: str = ""

    _l = field_validator("dependencies", mode="before")(lambda cls, v: _str_list(v))

    @field_validator("assignment_type", mode="before")
    @classmethod
    def _at(cls, v):
        return _enum(v, ("direct", "volunteered", "accepted", "self_commit"), None)

    @field_validator("priority", mode="before")
    @classmethod
    def _p(cls, v):
        return _enum(v, ("critical", "high", "medium", "low"), None)

    @field_validator("priority_basis", mode="before")
    @classmethod
    def _pb(cls, v):
        return _enum(v, ("stated", "inferred"), None)

    @field_validator("assignee_name", "due_text", "assignment_segment", "related_feature", mode="before")
    @classmethod
    def _nullish(cls, v):
        if v is None:
            return None
        s = str(v).strip()
        return None if s.lower() in ("", "null", "none", "unassigned", "unknown", "n/a") else s

    @field_validator("blockers", mode="before")
    @classmethod
    def _bl(cls, v):
        return "; ".join(_str_list(v)) if isinstance(v, list) else (v or "")


class FeatureX(_Item):
    title: str
    description: str = ""
    purpose: str = ""
    problem: str = ""
    expected_behavior: str = ""
    functional_requirements: list[str] = []
    nonfunctional_requirements: list[str] = []
    technical_notes: str = ""
    dependencies: list[str] = []
    module: str | None = None
    kind: str = "new"
    status: str = "proposed"
    people: list[str] = []

    _l = field_validator(
        "functional_requirements", "nonfunctional_requirements", "dependencies", "people", mode="before"
    )(lambda cls, v: _str_list(v))

    @field_validator("kind", mode="before")
    @classmethod
    def _k(cls, v):
        return _enum(v, ("new", "improvement", "bug", "ui", "api", "db", "perf", "security", "deprecation"), "new")

    @field_validator("status", mode="before")
    @classmethod
    def _s(cls, v):
        return _enum(v, ("proposed", "under_discussion", "approved", "rejected"), "proposed")


class DecisionX(_Item):
    title: str
    detail: str = ""
    reasoning: str = ""
    finality: str = "final"
    people: list[str] = []

    _l = field_validator("people", mode="before")(lambda cls, v: _str_list(v))

    @field_validator("finality", mode="before")
    @classmethod
    def _f(cls, v):
        return _enum(v, ("final", "provisional"), "provisional")


class IdeaX(_Item):
    title: str
    description: str = ""
    suggested_by: str | None = None
    rationale: str = ""
    status: str = "proposed"

    @field_validator("status", mode="before")
    @classmethod
    def _s(cls, v):
        return _enum(v, ("proposed", "under_discussion", "approved", "rejected"), "proposed")


class IssueX(_Item):
    title: str
    description: str = ""
    kind: str = "technical"
    severity: str | None = None
    owner: str | None = None
    suggested_solution: str = ""
    status: str = "open"

    @field_validator("kind", mode="before")
    @classmethod
    def _k(cls, v):
        return _enum(v, ("technical", "business", "blocker", "risk", "delay", "dependency"), "technical")

    @field_validator("severity", mode="before")
    @classmethod
    def _sev(cls, v):
        return _enum(v, ("critical", "high", "medium", "low"), None)

    @field_validator("status", mode="before")
    @classmethod
    def _s(cls, v):
        return _enum(v, ("open", "resolved", "mitigated"), "open")


class QuestionX(_Item):
    text: str
    asked_by: str | None = None
    answer: str | None = None
    answered_by: str | None = None
    answered: bool = False
    follow_up: bool = False


class KeyPointX(_Item):
    topic: str
    summary: str = ""
    category: str = "general"

    @field_validator("category", mode="before")
    @classmethod
    def _c(cls, v):
        return _enum(
            v, ("technical", "business", "concern", "suggestion", "explanation", "general"), "general"
        )


class SummaryX(Lenient):
    executive_summary: str = ""
    objectives: list[str] = []
    main_topics: list[str] = []
    outcomes: list[str] = []
    overall_status: str = ""
    evidence: list[EvidenceRef] = []

    _l = field_validator("objectives", "main_topics", "outcomes", mode="before")(lambda cls, v: _str_list(v))


class SpeakerIdX(Lenient):
    speaker_label: str
    name: str
    segment: str
    reason: str = ""


class WindowExtraction(Lenient):
    summary: SummaryX | None = None
    key_points: list[KeyPointX] = []
    decisions: list[DecisionX] = []
    ideas: list[IdeaX] = []
    features: list[FeatureX] = []
    issues: list[IssueX] = []
    questions: list[QuestionX] = []
    tasks: list[TaskX] = []
    speaker_identifications: list[SpeakerIdX] = []


class MergeGroup(Lenient):
    type: str
    ids: list[str] = Field(default_factory=list)
    reason: str = ""


class MergeResult(Lenient):
    groups: list[MergeGroup] = []


ITEM_LISTS = ("key_points", "decisions", "ideas", "features", "issues", "questions", "tasks")
