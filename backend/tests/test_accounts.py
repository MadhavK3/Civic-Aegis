"""Register with an emailed code, sign in, sign out and reset a password."""
import re

import httpx
import pytest

import main
from app.auth import local
from app.auth.guards import auth_state
from app.db.connection import get_pool
from app.routers import auth as auth_routes

EMAIL = "asha@example.test"
PASSWORD = "first-password"


@pytest.fixture
def outbox(monkeypatch):
    sent = []

    async def send(to, subject, body):
        sent.append((to, subject, body))

    monkeypatch.setattr(auth_routes, "send_mail", send)
    monkeypatch.setattr(local, "_secret", "test-signing-secret-long-enough-for-hs256")  # gitleaks:allow
    previous = auth_state.mode
    auth_state.configure("local")
    local._sessions.clear()
    yield sent
    auth_state.configure(previous)


def code_in(outbox) -> str:
    return re.search(r"\b(\d{6})\b", outbox[-1][1]).group(1)


def wrong_code(code: str) -> str:
    return "000000" if code != "000000" else "111111"


def run_client(db, steps):
    async def body():
        async with get_pool().acquire() as conn:
            await conn.execute("TRUNCATE app_user, auth_otp CASCADE")
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            await steps(client)

    db(body)


async def register(client, outbox, password=PASSWORD):
    sent = await client.post("/api/auth/register", json={"name": "Asha", "email": EMAIL, "password": password})
    assert sent.status_code == 202
    return await client.post("/api/auth/verify", json={"email": EMAIL, "password": password, "code": code_in(outbox)})


def test_register_needs_the_emailed_code_and_then_has_full_access(db, outbox):
    async def steps(client):
        assert (await client.get("/api/nodes")).status_code == 401
        await client.post("/api/auth/register", json={"name": "Asha", "email": EMAIL, "password": PASSWORD})
        code = code_in(outbox)

        async def try_login(password=PASSWORD, email=EMAIL):
            return (await client.post("/api/auth/login", json={"email": email, "password": password})).status_code

        async def try_verify(password, code):
            return await client.post("/api/auth/verify", json={"email": EMAIL, "password": password, "code": code})

        assert await try_login() == 401
        assert (await try_verify(PASSWORD, wrong_code(code))).status_code == 400
        assert (await try_verify("another-password", code)).status_code == 400
        done = await try_verify(PASSWORD, code)
        assert done.json() == {"user": {"name": "Asha", "email": EMAIL}}
        assert "httponly" in done.headers["set-cookie"].lower()
        assert (await client.get("/api/nodes")).status_code == 200
        assert (await client.get("/api/users")).status_code == 200, "every account has the same access"
        assert (await client.get("/api/auth/session")).json()["user"]["name"] == "Asha"
        await client.post("/api/auth/logout")
        assert (await client.get("/api/auth/session")).json() == {"mode": "local", "user": None}
        assert (await client.get("/api/nodes")).status_code == 401
        assert await try_login(email=EMAIL.upper()) == 200

    run_client(db, steps)


def test_a_reset_changes_the_password_and_ends_old_sessions(db, outbox):
    async def steps(client):
        await register(client, outbox)
        old_cookie = client.cookies[local.SESSION_COOKIE]
        assert (await client.post("/api/auth/forgot", json={"email": EMAIL})).status_code == 202
        reset = await client.post("/api/auth/reset", json={"email": EMAIL, "code": code_in(outbox), "password": "second-password"})
        assert reset.status_code == 200
        client.cookies.clear()
        stale = await client.get("/api/nodes", headers={"cookie": f"{local.SESSION_COOKIE}={old_cookie}"})
        assert stale.status_code == 401
        assert (await client.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})).status_code == 401
        assert (await client.post("/api/auth/login", json={"email": EMAIL, "password": "second-password"})).status_code == 200

    run_client(db, steps)


def test_unknown_addresses_get_no_hint_and_guessing_is_limited(db, outbox):
    async def steps(client):
        assert (await client.post("/api/auth/forgot", json={"email": "nobody@example.test"})).status_code == 202
        assert outbox == []
        await register(client, outbox)
        mails = len(outbox)
        again = await client.post("/api/auth/register", json={"name": "Other", "email": EMAIL, "password": "other-password"})
        assert again.status_code == 202 and "already have" in outbox[mails][2]

        await client.post("/api/auth/forgot", json={"email": EMAIL})
        code, sent = code_in(outbox), len(outbox)
        await client.post("/api/auth/forgot", json={"email": EMAIL})
        assert len(outbox) == sent, "a second code cannot be requested straight away"

        async def try_reset(value):
            return await client.post("/api/auth/reset", json={"email": EMAIL, "code": value, "password": "guessed-password"})

        for _ in range(local.OTP_ATTEMPTS):
            await try_reset(wrong_code(code))
        assert (await try_reset(code)).status_code == 400

        for _ in range(local.LOGIN_ATTEMPTS):
            await client.post("/api/auth/login", json={"email": EMAIL, "password": "nope-nope"})
        assert (await client.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})).status_code == 429

    run_client(db, steps)
