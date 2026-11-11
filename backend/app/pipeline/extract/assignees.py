"""Resolve names spoken in a meeting to workspace members, and verify that an assignment claimed by
the model is actually supported by the cited transcript segment."""

import uuid
from dataclasses import dataclass, field

from rapidfuzz import fuzz

from app.pipeline.extract.chunker import Line
from app.pipeline.extract.validate import normalize


@dataclass
class Person:
    member_id: uuid.UUID | None
    name: str
    aliases: list[str] = field(default_factory=list)

    def names(self) -> list[str]:
        return [self.name, *self.aliases]


@dataclass
class Resolution:
    member_id: uuid.UUID | None
    name: str | None  # canonical display name when resolved
    status: str  # resolved | ambiguous | unknown


class Roster:
    def __init__(self, people: list[Person]):
        self.people = people

    def resolve(self, raw: str | None) -> Resolution:
        if not raw:
            return Resolution(None, None, "unknown")
        key = normalize(raw)
        if not key:
            return Resolution(None, None, "unknown")

        def unique(hits: list[Person]) -> Resolution | None:
            ids = {(p.member_id or p.name) for p in hits}
            if len(ids) == 1:
                p = hits[0]
                return Resolution(p.member_id, p.name, "resolved")
            if len(ids) > 1:
                return Resolution(None, None, "ambiguous")
            return None

        # 1. exact name / alias
        if r := unique([p for p in self.people if any(normalize(n) == key for n in p.names())]):
            return r
        # 2. first-name / single token match ("Mohamed" vs "Mohamed Benali")
        tokens = set(key.split())
        if r := unique([p for p in self.people if any(tokens & set(normalize(n).split()) for n in p.names())]):
            return r
        # 3. fuzzy (spelling variants from ASR: Mohammed / Mohamed / Muhammad)
        if r := unique([
            p for p in self.people if max(fuzz.ratio(key, normalize(n)) for n in p.names()) >= 85
        ]):
            return r
        return Resolution(None, None, "unknown")

    def mentioned_in(self, text: str, person_name: str) -> bool:
        """Is this person (by name or alias) mentioned in the text?"""
        person = next((p for p in self.people if p.name == person_name), None)
        names = person.names() if person else [person_name]
        t = normalize(text)
        words = set(t.split())
        for n in names:
            nn = normalize(n)
            if not nn:
                continue
            if nn in t:
                return True
            first = nn.split()[0]
            if first in words:
                return True
            if any(fuzz.ratio(first, w) >= 85 for w in words if len(w) >= 3):
                return True
        return False


@dataclass
class AssignmentCheck:
    member_id: uuid.UUID | None
    raw_name: str | None
    assignment_type: str | None
    reasons: list[str]


def verify_assignment(
    roster: Roster, raw_name: str | None, assignment_type: str | None, assignment_ref: str | None,
    by_ref: dict[str, Line],
) -> AssignmentCheck:
    """The model's claimed assignee is kept only if the cited segment either names that person or
    was spoken by that (identified) person. Otherwise the task becomes unassigned for review."""
    if not raw_name:
        return AssignmentCheck(None, None, None, [])
    line = by_ref.get(assignment_ref or "")
    if line is None:
        return AssignmentCheck(None, raw_name, None, ["assignee_unverified"])

    res = roster.resolve(raw_name)
    canonical = res.name or raw_name

    named_in_segment = roster.mentioned_in(line.text, canonical) or roster.mentioned_in(line.text, raw_name)
    speaker_res = roster.resolve(line.speaker) if line.speaker_identified else Resolution(None, None, "unknown")
    spoken_by_assignee = line.speaker_identified and (
        (res.status == "resolved" and speaker_res.status == "resolved" and
         (speaker_res.member_id or speaker_res.name) == (res.member_id or res.name))
        or normalize(line.speaker) == normalize(raw_name)
    )

    if assignment_type in ("volunteered", "accepted", "self_commit"):
        supported = spoken_by_assignee
    elif assignment_type == "direct":
        supported = named_in_segment
    else:
        supported = named_in_segment or spoken_by_assignee
        assignment_type = "direct" if named_in_segment else ("self_commit" if spoken_by_assignee else None)

    if not supported and assignment_type == "accepted":
        # "Mohamed, can you handle X?" → "Sure." When the reply's speaker isn't identified, the
        # request right before it, addressed to the assignee by name, is itself a direct assignment.
        prev = by_ref.get(_prev_ref(assignment_ref))
        if prev and (roster.mentioned_in(prev.text, canonical) or roster.mentioned_in(prev.text, raw_name)):
            supported, assignment_type = True, "direct"

    if not supported:
        return AssignmentCheck(None, raw_name, None, ["assignee_unverified"])
    if res.status == "resolved":
        return AssignmentCheck(res.member_id, res.name, assignment_type, [])
    reason = "assignee_ambiguous" if res.status == "ambiguous" else "assignee_not_in_workspace"
    return AssignmentCheck(None, raw_name, assignment_type, [reason])


def _prev_ref(ref: str | None) -> str:
    try:
        return f"S{int((ref or '')[1:]) - 1:04d}"
    except ValueError:
        return ""
