"""Audio normalization (ffmpeg) and alignment of Whisper words with diarization turns."""

import asyncio
import json
import shutil
from pathlib import Path

from app.providers.diarization import Turn
from app.providers.stt.base import SttSegment


class AudioError(Exception):
    pass


async def _run(*args: str) -> tuple[int, str, str]:
    proc = await asyncio.create_subprocess_exec(
        *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
    )
    out, err = await proc.communicate()
    return proc.returncode, out.decode(errors="replace"), err.decode(errors="replace")


async def normalize_to_wav(src: Path, dest: Path) -> float:
    """Convert any audio/video file to 16 kHz mono PCM WAV. Returns duration in seconds."""
    if shutil.which("ffmpeg") is None:
        raise AudioError("ffmpeg is not installed (brew install ffmpeg)")
    code, _, err = await _run(
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dest),
    )
    if code != 0:
        raise AudioError(f"Could not decode audio: {err.strip()[:400]}")
    return await probe_duration(dest)


async def probe_duration(path: Path) -> float:
    code, out, err = await _run(
        "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)
    )
    if code != 0:
        raise AudioError(f"ffprobe failed: {err.strip()[:300]}")
    try:
        return float(json.loads(out)["format"]["duration"])
    except (KeyError, ValueError) as e:
        raise AudioError("Could not read audio duration") from e


def _overlap(a0: float, a1: float, b0: float, b1: float) -> float:
    return max(0.0, min(a1, b1) - max(a0, b0))


def _label_for(start: float, end: float, turns: list[Turn]) -> str | None:
    best, best_ov = None, 0.0
    for t in turns:
        if t.end < start:
            continue
        if t.start > end:
            break
        ov = _overlap(start, end, t.start, t.end)
        if ov > best_ov:
            best, best_ov = t.label, ov
    if best is None:  # word falls in a gap: use the nearest turn
        nearest = min(turns, key=lambda t: min(abs(t.start - end), abs(t.end - start)), default=None)
        best = nearest.label if nearest else None
    return best


def align(segments: list[SttSegment], turns: list[Turn]) -> list[tuple[SttSegment, str | None]]:
    """Assign a speaker label to each word and split Whisper segments where the speaker changes.
    Without diarization turns, every segment gets label None (unknown speaker)."""
    if not turns:
        return [(s, None) for s in segments]
    turns = sorted(turns, key=lambda t: t.start)
    out: list[tuple[SttSegment, str | None]] = []
    for seg in segments:
        if not seg.words:
            out.append((seg, _label_for(seg.start, seg.end, turns)))
            continue
        cur_label, cur_words = None, []
        for w in seg.words:
            label = _label_for(w.start, w.end, turns)
            if cur_words and label != cur_label:
                out.append((_from_words(cur_words, seg), cur_label))
                cur_words = []
            cur_label = label
            cur_words.append(w)
        if cur_words:
            out.append((_from_words(cur_words, seg), cur_label))
    return out


def _from_words(words, parent: SttSegment) -> SttSegment:
    text = "".join(w.text for w in words).strip()
    conf = sum(w.probability for w in words) / len(words)
    return SttSegment(
        start=words[0].start, end=words[-1].end, text=text, language=parent.language,
        confidence=round(conf, 3), words=list(words),
    )
