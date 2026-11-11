import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.core import db
from app.core.config import get_settings

db.configure(get_settings().test_database_url)

import app.models  # noqa: E402,F401
from app.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
async def _schema():
    async with db.engine().begin() as conn:
        await conn.run_sync(db.Base.metadata.drop_all)
        await conn.run_sync(db.Base.metadata.create_all)
    yield
    await db.engine().dispose()


@pytest.fixture(autouse=True)
async def _clean():
    yield
    names = ", ".join(t.name for t in db.Base.metadata.sorted_tables)
    async with db.engine().begin() as conn:
        await conn.execute(text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))


@pytest.fixture
async def session():
    async with db.sessionmaker()() as s:
        yield s


def new_client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.fixture
async def client():
    async with new_client() as c:
        yield c


async def register(c: AsyncClient, email="ahmed@example.com", name="Ahmed", password="password123"):
    r = await c.post("/api/v1/auth/register", json={"email": email, "name": name, "password": password})
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture
async def ws(client):
    """Registered user Ahmed (owner) + workspace with members Mohamed and Youssef."""
    await register(client)
    r = await client.post("/api/v1/workspaces", json={"name": "Acme", "timezone": "Africa/Casablanca"})
    w = r.json()
    for name, aliases in [("Mohamed", ["Mohammed", "Med"]), ("Youssef", ["Youssouf"])]:
        r = await client.post(
            f"/api/v1/workspaces/{w['id']}/members", json={"display_name": name, "aliases": aliases}
        )
        assert r.status_code == 201, r.text
    return w
