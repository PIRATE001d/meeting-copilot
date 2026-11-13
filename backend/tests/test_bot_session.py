import uuid
from types import SimpleNamespace

import pytest

from app.bot import browser, meet_bot


def _settings(tmp_path, guest: bool):
    return SimpleNamespace(bot_guest=guest, bot_auth_state=str(tmp_path / "bot-auth.json"),
                           bot_profile_dir=str(tmp_path / "profile"), bot_headless=True)


def test_guest_meetings_start_with_no_session(tmp_path, monkeypatch):
    monkeypatch.setattr(browser, "get_settings", lambda: _settings(tmp_path, guest=True))
    assert browser.meeting_session() is None


def test_signed_in_mode_needs_a_saved_session(tmp_path, monkeypatch):
    monkeypatch.setattr(browser, "get_settings", lambda: _settings(tmp_path, guest=False))
    with pytest.raises(browser.NotSignedIn, match="make bot-signin"):
        browser.meeting_session()
    (tmp_path / "bot-auth.json").write_text('{"cookies": [], "origins": []}')
    assert browser.meeting_session() == tmp_path / "bot-auth.json"


async def test_each_meeting_gets_its_own_context_from_the_saved_session(tmp_path, monkeypatch):
    calls = []

    class FakeBrowser:
        async def new_context(self, **kw):
            calls.append(kw)
            return object()

    async def fake_browser():
        return FakeBrowser()

    pool = browser.BrowserPool()
    monkeypatch.setattr(pool, "_get_browser", fake_browser)
    session = tmp_path / "bot-auth.json"
    await pool.new_context(session)
    await pool.new_context(None)
    assert calls[0]["storage_state"] == str(session)
    assert calls[1]["storage_state"] is None
    assert calls[0]["permissions"] == ["microphone", "camera"]


async def test_bot_fails_clearly_before_opening_chrome_when_not_signed_in(tmp_path, monkeypatch):
    monkeypatch.setattr(browser, "get_settings", lambda: _settings(tmp_path, guest=False))

    async def must_not_open(_session):
        raise AssertionError("Chrome should not be opened without a session")

    monkeypatch.setattr(meet_bot.pool, "new_context", must_not_open)
    statuses = []

    async def set_status(status, error):
        statuses.append((status, error))

    async def should_stop():
        return False

    await meet_bot.run_meet_bot(meeting_id=uuid.uuid4(), workspace_id=uuid.uuid4(),
                                url="https://meet.google.com/abc-defg-hij", bot_name="Saidso Notetaker",
                                token="t", set_status=set_status, should_stop=should_stop)
    assert statuses[0] == ("launching", None)
    assert statuses[-1][0] == "failed" and "make bot-signin" in statuses[-1][1]


def test_a_signed_out_session_never_replaces_a_good_one(tmp_path):
    out = tmp_path / "session.json"
    signed_in = {"cookies": [{"name": "SID", "domain": ".google.com", "value": "a"}], "origins": []}
    signed_out = {"cookies": [{"name": "NID", "domain": ".google.com", "value": "b"}], "origins": []}
    assert browser.save_session(signed_in, out) is True
    assert browser.save_session(signed_out, out) is False
    assert '"SID"' in out.read_text()
