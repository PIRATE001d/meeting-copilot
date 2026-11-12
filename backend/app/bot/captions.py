"""Turns repeated snapshots of Meet's caption panel into a timeline of who said what.

Meet shows a few caption blocks at a time; the newest block keeps growing while someone talks,
and older blocks scroll away. Every snapshot is a list of {"name", "text"} in screen order.
"""

from dataclasses import asdict, dataclass

from rapidfuzz import fuzz

CAPTION_LAG_MS = 1200  # captions appear slightly after the words are spoken
IGNORED_NAMES = {"you", "vous", "أنت"}  # the bot's own (muted) tile


@dataclass
class Caption:
    speaker: str
    text: str
    start_ms: int
    end_ms: int


class CaptionTracker:
    def __init__(self):
        self.items: list[Caption] = []

    def update(self, blocks: list[dict], now_ms: int) -> None:
        for b in blocks:
            name, text = (b.get("name") or "").strip(), (b.get("text") or "").strip()
            if not name or not text or name.lower() in IGNORED_NAMES:
                continue
            existing = self._match(name, text)
            if existing is None:
                self.items.append(Caption(name, text, max(0, now_ms - CAPTION_LAG_MS - _speech_ms(text)), now_ms))
            elif text != existing.text:
                if len(text) >= len(existing.text) or not existing.text.startswith(text):
                    existing.text = text
                existing.end_ms = now_ms

    def _match(self, name: str, text: str) -> Caption | None:
        for c in reversed(self.items[-8:]):
            if c.speaker != name:
                continue
            head = c.text[:40]
            # same block if it grew from the old text (Meet also rewrites the last few words)
            if text.startswith(head) or c.text.startswith(text[:40]) or fuzz.partial_ratio(head, text) >= 85:
                return c
        return None

    def speakers(self) -> list[str]:
        return list(dict.fromkeys(c.speaker for c in self.items))

    def export(self) -> list[dict]:
        return [asdict(c) for c in self.items]


def _speech_ms(text: str) -> int:
    # rough: ~2.5 words per second, capped so a long block doesn't start too early
    return min(int(len(text.split()) / 2.5 * 1000), 8000)


def speaker_for_segment(start_ms: int, end_ms: int, text: str, captions: list[dict]) -> str | None:
    """Pick the caption speaker for a transcript segment: best text match within a time window,
    falling back to the caption with the largest time overlap."""
    window = [c for c in captions if c["end_ms"] >= start_ms - 4000 and c["start_ms"] <= end_ms + 4000]
    if not window:
        return None
    best, best_score = None, 0
    for c in window:
        score = fuzz.partial_ratio(_norm(text), _norm(c["text"])) if len(text) > 8 else 0
        if score > best_score:
            best, best_score = c, score
    if best is not None and best_score >= 70:
        return best["speaker"]
    overlap = lambda c: max(0, min(end_ms, c["end_ms"]) - max(start_ms, c["start_ms"]))  # noqa: E731
    top = max(window, key=overlap)
    return top["speaker"] if overlap(top) > 0 else None


def _norm(s: str) -> str:
    return " ".join("".join(ch.lower() if ch.isalnum() else " " for ch in s).split())
