import json

import pytest

from app.api import system
from app.core.config import get_settings


async def _fake_provider_checks(monkeypatch):
    async def openrouter(_client):
        return [system._check("openrouter_key", "OpenRouter key", "ok", "Valid.")]

    async def stt(_client, provider):
        return system._check(f"{provider}_key", provider, "error", "Rejected: the key is wrong or revoked.")

    monkeypatch.setattr(system, "check_openrouter", openrouter)
    monkeypatch.setattr(system, "check_stt_key", stt)
    system._cache.update(at=0.0, wall=0.0, checks=None)


async def test_admins_see_every_check_and_no_secrets(client, ws, monkeypatch):
    await _fake_provider_checks(monkeypatch)
    s = get_settings()
    monkeypatch.setattr(s, "assemblyai_api_key", "aai-secret-value")
    monkeypatch.setattr(s, "live_stt", "assemblyai")

    r = await client.get(f"/api/v1/workspaces/{ws['id']}/system-status?refresh=true")
    assert r.status_code == 200, r.text
    checks = {c["key"]: c for c in r.json()["checks"]}
    assert checks["database"]["status"] == "ok"
    assert checks["live_stt"]["status"] == "ok"
    assert checks["assemblyai_key"]["status"] == "error"
    assert "aai-secret-value" not in r.text


async def test_live_transcription_without_its_key_is_an_error(client, ws, monkeypatch):
    await _fake_provider_checks(monkeypatch)
    s = get_settings()
    monkeypatch.setattr(s, "deepgram_api_key", None)
    monkeypatch.setattr(s, "live_stt", "deepgram")

    r = await client.get(f"/api/v1/workspaces/{ws['id']}/system-status?refresh=true")
    live = next(c for c in r.json()["checks"] if c["key"] == "live_stt")
    assert live["status"] == "error" and "DEEPGRAM_API_KEY" in live["fix"]


async def test_notetaker_account_states():
    class FakeRedis:
        def __init__(self, value):
            self.value = value

        async def get(self, _key):
            return self.value

    assert (await system.check_notetaker_account(FakeRedis(None)))["status"] == "error"
    guest = json.dumps({"mode": "guest", "signed_in": False})
    assert (await system.check_notetaker_account(FakeRedis(guest)))["status"] == "warning"
    out = json.dumps({"mode": "account", "signed_in": False})
    assert "Connect" in (await system.check_notetaker_account(FakeRedis(out)))["fix"]
    ok = json.dumps({"mode": "account", "signed_in": True, "email": "notetaker@example.com"})
    assert (await system.check_notetaker_account(FakeRedis(ok)))["detail"] == "Signed in as notetaker@example.com."


async def test_members_who_are_not_admins_cannot_see_it(client, ws):
    from tests.conftest import new_client, register

    r = await client.post(f"/api/v1/workspaces/{ws['id']}/members",
                          json={"display_name": "Sara", "email": "sara@example.com", "role": "member"})
    assert r.status_code == 201, r.text
    async with new_client() as other:
        await register(other, email="sara@example.com", name="Sara")
        r = await other.get(f"/api/v1/workspaces/{ws['id']}/system-status")
        assert r.status_code == 403


@pytest.fixture
async def connect_redis(monkeypatch):
    """Real Redis under test-only keys, so a running bot worker is never touched; jobs are recorded."""
    from redis.asyncio import Redis

    from app.workers import queue

    keys = {"BOT_HEARTBEAT": "test:bots:health-check", "CONNECT_STATE_KEY": "test:bot:connect",
            "CONNECT_DONE_KEY": "test:bot:connect:done"}
    for name, key in keys.items():
        monkeypatch.setattr(system, name, key)
    jobs = []

    async def record(job, *args):
        jobs.append(job)

    queue.set_enqueue(record)
    redis = Redis.from_url(get_settings().redis_url)
    yield redis, jobs
    await redis.delete(*keys.values())
    await redis.aclose()
    queue.set_enqueue(queue._arq_enqueue)


async def test_connect_opens_one_sign_in_window_at_a_time(client, ws, connect_redis):
    redis, jobs = connect_redis
    await redis.set("test:bots:health-check", "alive")
    url = f"/api/v1/workspaces/{ws['id']}/notetaker/connect"

    first = await client.post(url)
    again = await client.post(url)
    assert first.status_code == again.status_code == 200, first.text
    assert first.json()["state"] == again.json()["state"] == "starting"
    assert jobs == ["connect_account"]
    assert (await client.get(url)).json()["state"] == "starting"


async def test_connect_needs_the_bot_worker(client, ws, connect_redis):
    _redis, jobs = connect_redis
    r = await client.post(f"/api/v1/workspaces/{ws['id']}/notetaker/connect")
    assert r.status_code == 409 and "bot worker" in r.json()["detail"]
    assert jobs == []


async def test_the_page_gets_the_screen_password_but_not_its_address(client, ws, connect_redis):
    redis, _jobs = connect_redis
    screen = {"host": "172.18.0.9", "port": 5900, "password": "pw123456"}
    await redis.set("test:bot:connect", json.dumps({"state": "open", "error": None, "screen": screen}))
    r = await client.get(f"/api/v1/workspaces/{ws['id']}/notetaker/connect")
    assert r.json() == {"state": "open", "error": None, "mode": "screen", "password": "pw123456"}
    assert "172.18.0.9" not in r.text
