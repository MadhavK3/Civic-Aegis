"""
Accounts kept in our own database: Argon2 password hashes, emailed one-time codes
and a signed session cookie. Every account has the same, full access.
"""
import asyncio
import hashlib
import hmac
import logging
import secrets
import time
import uuid
from typing import Optional

import asyncpg
import jwt
from pwdlib import PasswordHash

from app.core.config import BACKEND_DIR, settings

from .principal import ADMIN, Principal
from .repo import pool

logger = logging.getLogger("auth.local")

SESSION_COOKIE = "civic_session"
SESSION_TTL_SEC = 7 * 24 * 3600
OTP_TTL_SEC = 10 * 60
OTP_RESEND_SEC = 60
OTP_PER_HOUR = 5
OTP_ATTEMPTS = 5
LOGIN_ATTEMPTS = 5
LOCK_SEC = 15 * 60
SUB_PREFIX = "local:"

REGISTER = "register"
RESET = "reset"

_passwords = PasswordHash.recommended()
# Checked when there is no such account, so the answer takes as long either way
_DUMMY_HASH = _passwords.hash(secrets.token_urlsafe(16))
_secret: Optional[str] = None


class LoginLocked(Exception):
    pass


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


async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_passwords.hash, password)


async def password_matches(password: str, hashed: Optional[str]) -> bool:
    matches = await asyncio.to_thread(_passwords.verify, password, hashed or _DUMMY_HASH)
    return matches and hashed is not None


def _otp_hash(email: str, purpose: str, code: str) -> str:
    return hmac.new(_signing_secret().encode(), f"{purpose}:{email}:{code}".encode(), hashlib.sha256).hexdigest()


async def account(email: str) -> Optional[asyncpg.Record]:
    async with pool().acquire() as conn:
        return await conn.fetchrow(
            "SELECT id, cognito_sub, email, display_name, password_hash, email_verified, session_version, disabled, "
            "locked_until > CURRENT_TIMESTAMP AS locked FROM app_user WHERE lower(email) = $1", email)


async def issue_code(email: str, purpose: str, name: Optional[str] = None, password_hash: Optional[str] = None) -> Optional[str]:
    """A new six digit code, or None while the last one is too fresh or the hourly limit is reached.
    A registration keeps the name and password it came with until the code is confirmed."""
    code = f"{secrets.randbelow(1_000_000):06d}"
    async with pool().acquire() as conn:
        stored = await conn.fetchval("""
            INSERT INTO auth_otp AS o (email, purpose, code_hash, display_name, password_hash, expires_at)
            VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP + make_interval(secs => $6))
            ON CONFLICT (email, purpose) DO UPDATE SET
                code_hash = EXCLUDED.code_hash,
                display_name = COALESCE(EXCLUDED.display_name, o.display_name),
                password_hash = COALESCE(EXCLUDED.password_hash, o.password_hash),
                expires_at = EXCLUDED.expires_at,
                attempts = 0,
                sent_at = CURRENT_TIMESTAMP,
                sends = CASE WHEN o.window_start < CURRENT_TIMESTAMP - INTERVAL '1 hour' THEN 1 ELSE o.sends + 1 END,
                window_start = CASE WHEN o.window_start < CURRENT_TIMESTAMP - INTERVAL '1 hour'
                                    THEN CURRENT_TIMESTAMP ELSE o.window_start END
            WHERE o.sent_at < CURRENT_TIMESTAMP - make_interval(secs => $7)
              AND (o.sends < $8 OR o.window_start < CURRENT_TIMESTAMP - INTERVAL '1 hour')
            RETURNING 1
        """, email, purpose, _otp_hash(email, purpose, code), name, password_hash,
            OTP_TTL_SEC, OTP_RESEND_SEC, OTP_PER_HOUR)
    return code if stored else None


async def check_code(email: str, purpose: str, code: str) -> Optional[asyncpg.Record]:
    """The pending row when the code is right and in time. Every try counts against the code."""
    async with pool().acquire() as conn:
        row = await conn.fetchrow("""
            UPDATE auth_otp SET attempts = attempts + 1
            WHERE email = $1 AND purpose = $2 AND expires_at > CURRENT_TIMESTAMP AND attempts < $3
            RETURNING code_hash, display_name, password_hash
        """, email, purpose, OTP_ATTEMPTS)
    if row is None or not hmac.compare_digest(row["code_hash"], _otp_hash(email, purpose, code)):
        return None
    return row


async def activate(email: str, name: str, password_hash: str) -> Optional[asyncpg.Record]:
    """Creates the verified account. An existing verified one is never overwritten."""
    async with pool().acquire() as conn:
        async with conn.transaction():
            await conn.execute("""
                INSERT INTO app_user (cognito_sub, email, display_name, role, password_hash, email_verified)
                VALUES ($1, $2, $3, $4, $5, TRUE)
                ON CONFLICT (lower(email)) WHERE email IS NOT NULL DO UPDATE SET
                    cognito_sub = COALESCE(app_user.cognito_sub, EXCLUDED.cognito_sub),
                    display_name = EXCLUDED.display_name,
                    password_hash = EXCLUDED.password_hash,
                    email_verified = TRUE,
                    updated_at = CURRENT_TIMESTAMP
                WHERE NOT app_user.email_verified
            """, f"{SUB_PREFIX}{uuid.uuid4()}", email, name, ADMIN, password_hash)
            await conn.execute("DELETE FROM auth_otp WHERE email = $1 AND purpose = $2", email, REGISTER)
    return await account(email)


async def set_password(email: str, password_hash: str):
    """Also signs out every existing session and lifts a lock."""
    async with pool().acquire() as conn:
        async with conn.transaction():
            sub = await conn.fetchval("""
                UPDATE app_user SET password_hash = $2, email_verified = TRUE, session_version = session_version + 1,
                       failed_logins = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
                WHERE lower(email) = $1 RETURNING cognito_sub
            """, email, password_hash)
            await conn.execute("DELETE FROM auth_otp WHERE email = $1 AND purpose = $2", email, RESET)
    forget(sub)


async def authenticate(email: str, password: str) -> Optional[asyncpg.Record]:
    """The account when the password is right. Repeated wrong ones lock it for a while."""
    row = await account(email)
    if row is not None and row["locked"]:
        raise LoginLocked()
    usable = row is not None and row["email_verified"] and not row["disabled"]
    if not await password_matches(password, row["password_hash"] if usable else None):
        if usable:
            async with pool().acquire() as conn:
                await conn.execute("""
                    UPDATE app_user SET
                        failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
                        locked_until = CASE WHEN failed_logins + 1 >= $2
                                            THEN CURRENT_TIMESTAMP + make_interval(secs => $3) ELSE locked_until END
                    WHERE id = $1
                """, row["id"], LOGIN_ATTEMPTS, LOCK_SEC)
        return None
    async with pool().acquire() as conn:
        await conn.execute("UPDATE app_user SET failed_logins = 0, locked_until = NULL WHERE id = $1", row["id"])
    return row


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
