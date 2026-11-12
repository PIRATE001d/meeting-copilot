"""Deepgram batch STT: response mapping (offline), provider selection, and a key-gated live call."""

import json
import os
from pathlib import Path

import httpx
import pytest

from app.core.config import get_settings
from app.pipeline.process import provider_speakers
from app.providers import stt as stt_pkg
from app.providers.stt import deepgram
from app.providers.stt.base import SttSegment
from app.providers.stt.deepgram import DeepgramSTT, batch_language, map_response, merge_utterances

FIXTURE = Path(__file__).parent / "fixtures" / "deepgram_prerecorded.json"
ROOT = Path(__file__).resolve().parents[2]


def load():
    return json.loads(FIXTURE.read_text())


def test_maps_utterances_to_segments():
    segs = map_response(load())
    assert len(segs) == 2  # empty utterance dropped
    a, b = segs
    assert (a.start, a.end, a.text) == (0.5, 2.2, "Bonjour Ahmed. On commence ?")
    assert a.speaker == 0 and b.speaker == 1
    assert a.language == "fr" and a.confidence == 0.958
    assert [w.text for w in a.words] == [" Bonjour", " Ahmed.", " On", " commence ?"]
    assert a.words[1].probability == 0.9 and a.words[1].speaker == 0
    # Word texts join back into the segment text, which audio.align relies on.
    assert "".join(w.text for w in b.words).strip() == b.text


def test_falls_back_to_channel_transcript_without_utterances():
    body = load()
    del body["results"]["utterances"]
    [seg] = map_response(body)
    assert seg.text.startswith("Bonjour") and seg.start == 0.5 and seg.end == 3.8
    assert seg.speaker is None  # two speakers in one segment: no single label
    assert len(seg.words) == 6 and seg.language == "fr"


def test_language_fallback_when_words_have_none():
    body = load()
    for u in body["results"]["utterances"]:
        for w in u["words"]:
            w.pop("language")
    body["results"]["channels"][0].pop("detected_language")
    body["results"]["channels"][0]["alternatives"][0].pop("languages")
    assert map_response(body, fallback_language="ar")[0].language == "ar"


def test_provider_speakers_labels_or_defers_to_pyannote():
    segs = map_response(load())
    assert [label for _, label in provider_speakers(segs)] == ["SPEAKER_00", "SPEAKER_01"]
    assert provider_speakers([SttSegment(0, 1, "hi")]) is None  # whisper output → run pyannote
    assert provider_speakers([]) is None


def test_request_params_and_mapping(monkeypatch, tmp_path):
    wav = tmp_path / "a.wav"
    wav.write_bytes(b"RIFF....WAVE")
    seen = {}

    def handler(request: httpx.Request):
        seen["url"] = request.url
        seen["auth"] = request.headers["authorization"]
        seen["ctype"] = request.headers["content-type"]
        return httpx.Response(200, json=load())

    real_client = httpx.Client
    monkeypatch.setattr(deepgram.httpx, "Client",
                        lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    progress = []
    stt = DeepgramSTT(api_key="k", model="nova-3", language="multi", diarize=True)
    segs = stt.transcribe_file(wav, None, progress.append, "Ahmed, Mohamed, Ahmed")
    q = seen["url"].params
    assert seen["auth"] == "Token k" and seen["ctype"] == "audio/wav"
    assert q["model"] == "nova-3" and q["language"] == "multi"
    assert q["diarize"] == q["utterances"] == q["smart_format"] == q["punctuate"] == "true"
    assert q.get_list("keyterm") == ["Ahmed", "Mohamed"]
    assert progress == [1.0] and len(segs) == 2

    stt.transcribe_file(wav, "ar", None, None)
    assert seen["url"].params["language"] == "ar" and "keyterm" not in seen["url"].params


def test_http_error_raises(monkeypatch, tmp_path):
    wav = tmp_path / "a.wav"
    wav.write_bytes(b"x")
    real_client = httpx.Client
    monkeypatch.setattr(deepgram.httpx, "Client", lambda **kw: real_client(
        transport=httpx.MockTransport(lambda r: httpx.Response(401, text="bad key")), **kw))
    with pytest.raises(RuntimeError, match="Deepgram 401"):
        DeepgramSTT(api_key="k").transcribe_file(wav)


def test_transcribe_array_not_supported():
    with pytest.raises(NotImplementedError):
        DeepgramSTT(api_key="k").transcribe_array(None)


@pytest.mark.parametrize("choice,key,expected", [
    ("deepgram", "k", "deepgram"),
    ("deepgram", None, "faster-whisper"),
    ("whisper", "k", "faster-whisper"),
    ("bogus", "k", "faster-whisper"),
])
def test_batch_stt_selection(monkeypatch, choice, key, expected):
    s = get_settings()
    monkeypatch.setattr(s, "batch_stt", choice)
    monkeypatch.setattr(s, "deepgram_api_key", key)
    monkeypatch.setattr(stt_pkg, "_batch", None)
    try:
        assert stt_pkg.get_batch_stt().name == expected  # whisper model loads lazily, not here
    finally:
        stt_pkg._batch = None


@pytest.mark.skipif(not (os.environ.get("DEEPGRAM_API_KEY") or get_settings().deepgram_api_key),
                    reason="DEEPGRAM_API_KEY not set")
def test_live_deepgram_transcribes_sample():
    sample = next(iter(sorted((ROOT / "samples").glob("*.wav"))), None)
    if sample is None:
        pytest.skip("no samples/*.wav (run make sample)")
    key = os.environ.get("DEEPGRAM_API_KEY") or get_settings().deepgram_api_key
    segs = DeepgramSTT(api_key=key).transcribe_file(sample, None, None, "Ahmed, Mohamed, Youssef")
    assert segs and all(sg.text and sg.words for sg in segs)
    assert all(sg.speaker is not None for sg in segs)
    assert all(segs[i].start <= segs[i + 1].start for i in range(len(segs) - 1))


def _seg(start, end, text, speaker=0, n=1):
    return SttSegment(start, end, text, confidence=0.9, speaker=speaker,
                      words=[deepgram.Word(start, end, " w", 0.9, speaker) for _ in range(n)])


def test_merge_utterances_joins_pause_split_pieces_into_sentences():
    merged = merge_utterances([
        _seg(0.0, 1.0, "السلام عليكم"), _seg(1.6, 2.4, "يالله نبداو."),  # same speaker, short gap
        _seg(2.8, 3.5, "next one"),            # previous ended a sentence: new segment
        _seg(3.9, 4.5, "other", speaker=1),    # speaker change
        _seg(7.0, 8.0, "late", speaker=1),     # gap > 1 s
    ])
    assert [s.text for s in merged] == ["السلام عليكم يالله نبداو.", "next one", "other", "late"]
    assert (merged[0].start, merged[0].end, len(merged[0].words), merged[0].speaker) == (0.0, 2.4, 2, 0)


def test_merge_utterances_caps_length():
    pieces = [_seg(i * 1.5, i * 1.5 + 1.2, f"p{i}") for i in range(20)]  # no punctuation, 30 s
    assert all(s.end - s.start <= deepgram.MERGE_MAX_S for s in merge_utterances(pieces))
    assert len(merge_utterances(pieces)) > 1


def test_batch_language_avoids_ar_ma():
    assert batch_language("ar-MA") == "ar" and batch_language("multi") == "multi" and batch_language("fr") == "fr"
    assert dict(DeepgramSTT(api_key="k").params("ar-MA", None))["language"] == "ar"
