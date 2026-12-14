"""
The signed session cookie and the app_user row that mirrors each Cognito user.
Every account has the same, full access.
"""
import secrets
import time
from typing import Optional

import asyncpg
import jwt

from app.core.config import BACKEND_DIR, settings

from .principal import ADMIN, Principal
from .repo import pool

SESSION_COOKIE = "civic_session"
SESSION_TTL_SEC = 7 * 24 * 3600

_secret: Optional[str] = None


def _signing_secret() -> str:
    """AUTH_SECRET, else a random key created once and kept beside the other runtime files."""
    global _secret
    if _secret is None:
        _secret = settings.AUTH_SECRET
    if not _secret:
        path = BACKEND_DIR / "data" / "auth_secret"
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with path.open("x", encoding="ascii") as handle:
                handle.write(secrets.token_hex(32))
        except FileExistsError:
            pass
        _secret = path.read_text(encoding="ascii").strip()
    return _secret


async def mirror(attributes: dict) -> asyncpg.Record:
    """
    The app_user row of a user Cognito has just signed in. Matched by the confirmed
    email, so a person an admin added earlier keeps their row.
    """
    email = attributes["email"].lower()
    async with pool().acquire() as conn:
        return await conn.fetchrow("""
            INSERT INTO app_user (cognito_sub, email, display_name, role, email_verified)
            VALUES ($1, $2, $3, $4, TRUE)
            ON CONFLICT (lower(email)) WHERE email IS NOT NULL DO UPDATE SET
                cognito_sub = EXCLUDED.cognito_sub, email_verified = TRUE, updated_at = CURRENT_TIMESTAMP
            RETURNING id, cognito_sub, email, display_name, session_version, disabled, phone_cipher, phone_verified
        """, attributes["sub"], email, attributes.get("name") or email, ADMIN)


async def save_phone(user_id, birthdate, phone_cipher: str, phone_last4: str, verified: bool):
    async with pool().acquire() as conn:
        await conn.execute("""
            UPDATE app_user SET birthdate = COALESCE($2, birthdate), phone_cipher = $3, phone_last4 = $4,
                   phone_verified = $5, updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
        """, user_id, birthdate, phone_cipher, phone_last4, verified)


async def end_sessions(email: str):
    """Signs out every existing session of this account."""
    async with pool().acquire() as conn:
        sub = await conn.fetchval(
            "UPDATE app_user SET session_version = session_version + 1 WHERE lower(email) = $1 RETURNING cognito_sub",
            email)
    forget(sub)


def session_token(row: asyncpg.Record) -> str:
    claims = {"sub": row["cognito_sub"], "ver": row["session_version"], "exp": int(time.time()) + SESSION_TTL_SEC}
    return jwt.encode(claims, _signing_secret(), algorithm="HS256")


_sessions: dict = {}


def forget(sub: Optional[str]):
    _sessions.pop(sub or "", None)


async def session_principal(token: Optional[str]) -> Optional[Principal]:
    """Who the cookie belongs to, or None when it is missing, expired, revoked or disabled."""
    if not token:
        return None
    try:
        claims = jwt.decode(token, _signing_secret(), algorithms=["HS256"], options={"require": ["exp", "sub"]})
    except jwt.PyJWTError:
        return None
    sub = claims["sub"]
    cached = _sessions.get(sub)
    if cached is None or time.monotonic() - cached[0] >= 30:
        async with pool().acquire() as conn:
            row = await conn.fetchrow(
                "SELECT display_name, email, session_version, disabled FROM app_user WHERE cognito_sub = $1", sub)
        cached = _sessions[sub] = (time.monotonic(), row)
    row = cached[1]
    if row is None or row["disabled"] or row["session_version"] != claims.get("ver"):
        return None
    return Principal(sub=sub, role=ADMIN, name=row["display_name"], email=row["email"] or "", groups=[ADMIN])
