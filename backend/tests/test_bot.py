import uuid

import pytest

from app.bot.captions import CaptionTracker, speaker_for_segment
from app.bot.meet_bot import in_english, normalize_meet_url, pick_join_button
from app.pipeline.process import ensure_participants, label_from_captions
from app.workers import queue


def test_meet_url_validation():
    assert normalize_meet_url("meet.google.com/abc-defg-hij") == "https://meet.google.com/abc-defg-hij"
    assert normalize_meet_url(" https://meet.google.com/abc-defg-hij?authuser=0 ").endswith("?authuser=0")
    assert normalize_meet_url("https://meet.google.com/meet/snf-bgyt-eft") == "https://meet.google.com/snf-bgyt-eft"
    for bad in ("https://evil.com/abc-defg-hij", "https://meet.google.com/lookup/xyz", "zoom.us/j/123"):
        with pytest.raises(ValueError):
            normalize_meet_url(bad)


def test_meet_link_opens_in_english_whatever_the_link_asked_for():
    assert in_english("https://meet.google.com/abc-defg-hij?authuser=1&hl=fr") == \
        "https://meet.google.com/abc-defg-hij?authuser=1&hl=en"


@pytest.mark.parametrize("labels, expected", [
    (["Other ways to join", "Join now", "Ask to join"], ("Join now", False)),
    (["Turn off microphone", "Other ways to join", "Ask to join"], ("Ask to join", True)),
    (["Join meeting"], ("Join meeting", False)),
    (["Switch here"], ("Switch here", False)),
    (["Other ways to join", "Join and use a phone for audio", "Use Companion mode"], None),
])
def test_join_button_is_picked_by_meaning_not_exact_label(labels, expected):
    assert pick_join_button(labels) == expected


def test_caption_tracker_grows_blocks_and_splits_speakers():
    t = CaptionTracker()
    t.update([{"name": "Ahmed", "text": "We need to"}], 3000)
    t.update([{"name": "Ahmed", "text": "We need to implement authentication."}], 4000)
    t.update([{"name": "Ahmed", "text": "We need to implement authentication."},
              {"name": "Mohamed Bencheikh", "text": "I think Google"}], 6000)
    t.update([{"name": "Mohamed Bencheikh", "text": "I think Google login would be better."}], 7500)
    t.update([{"name": "You", "text": "ignored"}], 8000)
    items = t.export()
    assert [(c["speaker"], c["text"]) for c in items] == [
        ("Ahmed", "We need to implement authentication."),
        ("Mohamed Bencheikh", "I think Google login would be better."),
    ]
    assert items[0]["end_ms"] == 4000 and items[1]["start_ms"] < 6000  # unchanged text = not speaking
    assert t.speakers() == ["Ahmed", "Mohamed Bencheikh"]


CAPS = [
    {"speaker": "Ahmed", "text": "Mohamed can you handle the authentication API", "start_ms": 20000, "end_ms": 24000},
    {"speaker": "Mohamed Bencheikh", "text": "sure I will do it", "start_ms": 24500, "end_ms": 26500},
    {"speaker": "Youssef", "text": "I can handle the backend", "start_ms": 40000, "end_ms": 42000},
]


def test_speaker_for_segment_text_then_time():
    assert speaker_for_segment(21000, 24000, "Mohamed, can you handle the authentication API?", CAPS) == "Ahmed"
    assert speaker_for_segment(24600, 26000, "Sure, I will do it.", CAPS) == "Mohamed Bencheikh"
    # text differs (captions in another language) → falls back to time overlap
    assert speaker_for_segment(40100, 41800, "Je peux gérer le backend", CAPS) == "Youssef"
    assert speaker_for_segment(90000, 92000, "nobody captioned this", CAPS) is None


def test_label_from_captions_keeps_fallback_label():
    rows = [(21000, 24000, "SPEAKER_00", "Mohamed, can you handle the authentication API?", "en", 0.9),
            (90000, 92000, "SPEAKER_01", "unrelated", "en", 0.9)]
    out = label_from_captions(rows, CAPS)
    assert [r[2] for r in out] == ["Ahmed", "SPEAKER_01"]


async def test_bot_endpoints_and_caption_participants(client, ws, session):
    wid = ws["id"]
    sent = []

    async def fake_enqueue(job, *args):
        sent.append((job, args))

    class FakeRedis:
        def __init__(self):
            self.keys = {}

        async def set(self, k, v, ex=None):
            self.keys[k] = v

    old_enqueue, old_pool = queue.enqueue, queue.pool
    fake = FakeRedis()
    queue.set_enqueue(fake_enqueue)

    async def fake_pool():
        return fake

    queue.pool = fake_pool
    try:
        members = {m["display_name"]: m["id"] for m in (await client.get(f"/api/v1/workspaces/{wid}/members")).json()}
        mid = (await client.post(f"/api/v1/workspaces/{wid}/meetings", json={
            "title": "Sync", "participants": [{"display_name": "Mohamed", "member_id": members["Mohamed"]}],
        })).json()["id"]

        r = await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/bot", json={"meet_url": "https://zoom.us/j/1"})
        assert r.status_code == 400
        r = await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/bot", json={"meet_url": "meet.google.com/abc-defg-hij"})
        assert r.status_code == 202 and r.json()["bot_status"] == "queued"
        job, args = sent[0]
        assert job == "run_bot" and args[2] == "https://meet.google.com/abc-defg-hij" and args[3] == "Saidso Notetaker"
        # only one bot per meeting
        r = await client.post(f"/api/v1/workspaces/{wid}/meetings/{mid}/bot", json={"meet_url": "meet.google.com/abc-defg-hij"})
        assert r.status_code == 409
        # the bot's token works for the live endpoint's auth
        assert (await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {args[4]}"})).status_code == 200

        r = await client.delete(f"/api/v1/workspaces/{wid}/meetings/{mid}/bot")
        assert r.status_code == 200 and any("mc:bot:stop" in k for k in fake.keys)
        assert (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}")).json()["bot_status"] == "failed"

        # people seen in captions become participants, linked to members when the name matches
        await ensure_participants(uuid.UUID(mid), ["Mohamed Bencheikh", "Youssef", "Karim Guest", "SPEAKER_00"])
        parts = (await client.get(f"/api/v1/workspaces/{wid}/meetings/{mid}")).json()["participants"]
        by_name = {p["display_name"]: p for p in parts}
        assert set(by_name) == {"Mohamed", "Youssef", "Karim Guest"}
        assert "Mohamed Bencheikh" in by_name["Mohamed"]["aliases"]
        assert by_name["Youssef"]["member_id"] == members["Youssef"]
        assert by_name["Karim Guest"]["member_id"] is None
    finally:
        queue.set_enqueue(old_enqueue)
        queue.pool = old_pool
