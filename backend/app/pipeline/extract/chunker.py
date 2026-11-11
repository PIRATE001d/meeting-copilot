from dataclasses import dataclass


@dataclass
class Line:
    ref: str  # S0012
    start_ms: int
    speaker: str  # display name or label
    speaker_identified: bool
    text: str

    def render(self) -> str:
        return f"[{self.ref} | {fmt_ts(self.start_ms)} | {self.speaker}] {self.text}"


def fmt_ts(ms: int) -> str:
    s = ms // 1000
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def estimate_tokens(text: str) -> int:
    # ~4 chars/token for Latin scripts; Arabic tokenizes denser, so stay conservative.
    return len(text) // 3 + 1


def windows(lines: list[Line], max_tokens: int, overlap_ratio: float = 0.1) -> list[list[Line]]:
    """Split lines into windows of ~max_tokens, cut on segment boundaries, with overlap so
    statements that span a boundary are seen whole at least once."""
    if not lines:
        return []
    total = sum(estimate_tokens(ln.render()) for ln in lines)
    if total <= max_tokens:
        return [lines]
    out: list[list[Line]] = []
    i = 0
    overlap_tokens = int(max_tokens * overlap_ratio)
    while i < len(lines):
        cur, tokens, j = [], 0, i
        while j < len(lines) and (tokens + estimate_tokens(lines[j].render()) <= max_tokens or not cur):
            tokens += estimate_tokens(lines[j].render())
            cur.append(lines[j])
            j += 1
        out.append(cur)
        if j >= len(lines):
            break
        # step back for overlap
        back, k = 0, j
        while k > i + 1 and back < overlap_tokens:
            k -= 1
            back += estimate_tokens(lines[k].render())
        i = k
    return out
