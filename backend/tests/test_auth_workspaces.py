from tests.conftest import new_client, register


async def test_register_login_me_refresh_logout(client):
    out = await register(client)
    assert out["user"]["email"] == "ahmed@example.com"
    assert (await client.get("/api/v1/auth/me")).json()["name"] == "Ahmed"

    # duplicate email
    r = await client.post(
        "/api/v1/auth/register", json={"email": "AHMED@example.com", "name": "x", "password": "password123"}
    )
    assert r.status_code == 409

    async with new_client() as c2:
        r = await c2.post("/api/v1/auth/login", json={"email": "ahmed@example.com", "password": "wrong-pass"})
        assert r.status_code == 401
        r = await c2.post("/api/v1/auth/login", json={"email": "ahmed@example.com", "password": "password123"})
        assert r.status_code == 200
        # bearer token works too (used by the browser extension later)
        token = r.json()["access_token"]
    async with new_client() as c3:
        r = await c3.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200

    # refresh rotates: the old refresh cookie stops working
    old_refresh = client.cookies.get("mc_refresh")
    assert (await client.post("/api/v1/auth/refresh")).status_code == 200
    async with new_client() as c4:
        c4.cookies.set("mc_refresh", old_refresh)
        assert (await c4.post("/api/v1/auth/refresh")).status_code == 401

    assert (await client.post("/api/v1/auth/logout")).status_code == 204
    client.cookies.clear()
    assert (await client.get("/api/v1/auth/me")).status_code == 401


async def test_workspace_isolation_and_roles(client, ws):
    wid = ws["id"]
    members = (await client.get(f"/api/v1/workspaces/{wid}/members")).json()
    assert {m["display_name"] for m in members} == {"Ahmed", "Mohamed", "Youssef"}

    async with new_client() as outsider:
        await register(outsider, email="eve@example.com", name="Eve")
        assert (await outsider.get(f"/api/v1/workspaces/{wid}/members")).status_code == 404
        assert (await outsider.get("/api/v1/workspaces")).json() == []

    # add Sara as viewer by email, then she signs up and is linked automatically
    r = await client.post(
        f"/api/v1/workspaces/{wid}/members",
        json={"display_name": "Sara", "email": "sara@example.com", "role": "viewer"},
    )
    assert r.status_code == 201
    async with new_client() as sara:
        await register(sara, email="sara@example.com", name="Sara")
        mine = (await sara.get("/api/v1/workspaces")).json()
        assert [w["role"] for w in mine] == ["viewer"]
        # viewers can read but not create projects
        assert (await sara.get(f"/api/v1/workspaces/{wid}/projects")).status_code == 200
        r = await sara.post(f"/api/v1/workspaces/{wid}/projects", json={"name": "X"})
        assert r.status_code == 403

    r = await client.post(f"/api/v1/workspaces/{wid}/projects", json={"name": "Mobile app"})
    assert r.status_code == 201


async def test_last_owner_cannot_be_removed(client, ws):
    wid = ws["id"]
    me = next(w for w in (await client.get("/api/v1/workspaces")).json() if w["id"] == wid)
    r = await client.patch(f"/api/v1/workspaces/{wid}/members/{me['member_id']}", json={"role": "member"})
    assert r.status_code == 400
    r = await client.delete(f"/api/v1/workspaces/{wid}/members/{me['member_id']}")
    assert r.status_code == 400


async def test_aliases_are_deduplicated(client, ws):
    wid = ws["id"]
    r = await client.post(
        f"/api/v1/workspaces/{wid}/members",
        json={"display_name": "Karim", "aliases": ["Kareem", " kareem ", ""]},
    )
    assert r.json()["aliases"] == ["Kareem"]
