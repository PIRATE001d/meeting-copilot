"""Parse an existing transcript (text, or WebVTT/SRT exported by Meet/Teams/Zoom) into segments.

Accepted line formats (one utterance per line):
    [00:01:05] Ahmed: We need authentication.
    00:01:05 Ahmed: ...
    Ahmed: ...                      (no timestamps; synthetic 5 s spacing is used)
WebVTT cues with "<v Ahmed>text" voice tags or "Ahmed: text" bodies are also supported.
"""

import re
from dataclasses import dataclass


@dataclass
class ImportedSegment:
    start_ms: int
    end_ms: int
    speaker: str | None
    text: str


_TS = r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?"
_LINE = re.compile(rf"^\s*\[?\s*{_TS}\s*\]?\s*[-–]?\s*(?:([^:\[\]]{{1,60}}?)\s*:\s+)?(.+)$")
_PLAIN = re.compile(r"^\s*([^:\[\]]{1,60}?)\s*:\s+(.+)$")
_CUE = re.compile(rf"^\s*{_TS}\s*-->\s*{_TS}")
_VOICE = re.compile(r"^<v\s+([^>]+)>(.*?)(?:</v>)?$")


def _ms(h, m, s, frac) -> int:
    ms = int((frac or "0").ljust(3, "0")[:3])
    return ((int(h or 0) * 60 + int(m)) * 60 + int(s)) * 1000 + ms


def parse_transcript(text: str) -> list[ImportedSegment]:
    lines = [ln.rstrip() for ln in text.replace("\r\n", "\n").split("\n")]
    if any(_CUE.match(ln) for ln in lines[:50]):
        return _parse_cues(lines)
    out: list[ImportedSegment] = []
    t = 0
    for ln in lines:
        if not ln.strip():
            continue
        m = _LINE.match(ln)
        if m:
            start = _ms(*m.group(1, 2, 3, 4))
            speaker, body = m.group(5), m.group(6)
        else:
            m2 = _PLAIN.match(ln)
            start = t
            speaker, body = (m2.group(1), m2.group(2)) if m2 else (None, ln)
            if not m2 and out:  # continuation line
                out[-1].text += " " + ln.strip()
                continue
        out.append(ImportedSegment(start, start + 5000, speaker.strip() if speaker else None, body.strip()))
        t = start + 5000
    for a, b in zip(out, out[1:]):  # end each segment where the next begins
        if b.start_ms > a.start_ms:
            a.end_ms = b.start_ms
    return out


def _parse_cues(lines: list[str]) -> list[ImportedSegment]:
    out: list[ImportedSegment] = []
    i = 0
    while i < len(lines):
        m = _CUE.match(lines[i])
        if not m:
            i += 1
            continue
        start, end = _ms(*m.group(1, 2, 3, 4)), _ms(*m.group(5, 6, 7, 8))
        i += 1
        body: list[str] = []
        while i < len(lines) and lines[i].strip():
            body.append(lines[i].strip())
            i += 1
        text = " ".join(body)
        speaker = None
        if v := _VOICE.match(text):
            speaker, text = v.group(1).strip(), v.group(2).strip()
        elif p := _PLAIN.match(text):
            speaker, text = p.group(1).strip(), p.group(2).strip()
        text = re.sub(r"</?[^>]+>", "", text).strip()
        if text:
            out.append(ImportedSegment(start, end, speaker, text))
    return out
