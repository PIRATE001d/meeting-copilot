"""Deterministic checks applied to LLM output. Nothing the model says is stored unless it can be
traced back to the transcript."""

import json
import re
import unicodedata
from dataclasses import dataclass

from rapidfuzz import fuzz

from app.pipeline.extract.chunker import Line
from app.pipeline.extract.schemas import EvidenceRef

QUOTE_MIN_SCORE = 80


class JSONParseError(ValueError):
    pass


def parse_json_object(text: str) -> dict:
    """Extract the first JSON object from model output (tolerates code fences / leading prose)."""
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t, flags=re.I | re.M).strip()
    try:
        obj = json.loads(t)
        if isinstance(obj, dict):
            return obj
    except json.JSONDecodeError:
        pass
    start = t.find("{")
    if start == -1:
        raise JSONParseError("no JSON object found in model output")
    depth, in_str, esc = 0, False, False
    for i in range(start, len(t)):
        c = t[i]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
            continue
        if c == '"':
            in_str = True
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(t[start : i + 1])
                except json.JSONDecodeError as e:
                    raise JSONParseError(f"invalid JSON: {e}") from e
    raise JSONParseError("unterminated JSON object (output may have been truncated)")


def normalize(s: str) -> str:
    s = unicodedata.normalize("NFKC", s).lower()
    s = re.sub(r"[^\w\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


@dataclass
class CheckedEvidence:
    ref: str
    quote: str


def check_evidence(refs: list[EvidenceRef], by_ref: dict[str, Line], order: dict[str, int]) -> list[CheckedEvidence]:
    """Keep only evidence whose segment exists and whose quote really appears there (fuzzy, to
    tolerate punctuation/ASR noise). A quote may straddle into the neighbouring segment."""
    keep: list[CheckedEvidence] = []
    seen: set[str] = set()
    refs_sorted = sorted(by_ref, key=order.get)
    for ev in refs:
        line = by_ref.get(ev.segment)
        if line is None or ev.segment in seen:
            continue
        quote = ev.quote.strip()
        if not quote:  # no quote: accept the segment itself as evidence
            keep.append(CheckedEvidence(ev.segment, line.text))
            seen.add(ev.segment)
            continue
        q = normalize(quote)
        pos = order[ev.segment]
        neighbours = [line.text]
        if pos + 1 < len(refs_sorted):
            neighbours.append(line.text + " " + by_ref[refs_sorted[pos + 1]].text)
        if pos > 0:
            neighbours.append(by_ref[refs_sorted[pos - 1]].text + " " + line.text)
        score = max(fuzz.partial_ratio(q, normalize(n)) for n in neighbours)
        if len(q) < 4:  # too short to verify meaningfully
            score = 100 if q in normalize(line.text) else 0
        if score >= QUOTE_MIN_SCORE:
            keep.append(CheckedEvidence(ev.segment, quote))
            seen.add(ev.segment)
    return keep


def text_mentions(text: str, quote: str) -> bool:
    """True if `quote` (e.g. a deadline phrase) appears in `text`, fuzzily."""
    if not quote:
        return False
    return fuzz.partial_ratio(normalize(quote), normalize(text)) >= 85
