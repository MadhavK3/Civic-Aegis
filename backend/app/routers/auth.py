"""Sign in, register and password reset. Every route here is public."""
import logging
from contextlib import contextmanager
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, StringConstraints

from app.auth import guards, local, repo
from app.auth.mailer import MailError, send_mail

logger = logging.getLogger("routers.auth")

Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=254,
                                         pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Password = Annotated[str, Field(min_length=8, max_length=128)]
Code = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{6}$")]

CODE_SENT = {"status": "code_sent"}
BAD_CODE = "That code is wrong or has expired."


class Registration(BaseModel):
    name: Name
    email: Email
    password: Password


class Verification(BaseModel):
    email: Email
    password: Password
    code: Code


class Credentials(BaseModel):
    email: Email
    password: str = Field(min_length=1, max_length=128)


class EmailOnly(BaseModel):
    email: Email


class Reset(BaseModel):
    email: Email
    code: Code
    password: Password


@contextmanager
def service_errors():
    try:
        yield
    except repo.DatabaseUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except MailError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


async def mail_code(email: str, code: str, purpose: str):
    await send_mail(email, f"CIVIC-AEGIS code: {code}",
                    f"Your CIVIC-AEGIS code to {purpose} is {code}. It expires in {local.OTP_TTL_SEC // 60} minutes. "
                    "If you did not ask for it, ignore this email.")


def _secure(request: Request) -> bool:
    return "https" in (request.url.scheme, request.headers.get("x-forwarded-proto"))


def start_session(request: Request, response: Response, row) -> dict:
    response.set_cookie(local.SESSION_COOKIE, local.session_token(row), max_age=local.SESSION_TTL_SEC,
                        httponly=True, samesite="lax", secure=_secure(request))
    return {"user": {"name": row["display_name"], "email": row["email"]}}


def require_local_accounts():
    if guards.auth_state.mode != "local":
        raise HTTPException(status_code=404, detail="Accounts are not managed here.")


def create_auth_router():
    router = APIRouter(prefix="/api/auth", tags=["auth"])

    @router.get("/session")
    async def session(request: Request):
        """Who is signed in, if anyone. Never refuses, so the dashboard can decide what to show."""
        try:
            with service_errors():
                who = await guards.current_principal(request)
        except HTTPException as exc:
            if exc.status_code not in (401, 403):
                raise
            return {"mode": guards.auth_state.mode, "user": None}
        return {"mode": guards.auth_state.mode, "user": {"name": who.label, "email": who.email}}

    @router.post("/register", status_code=202)
    async def register(body: Registration):
        require_local_accounts()
        with service_errors():
            hashed = await local.hash_password(body.password)
            existing = await local.account(body.email)
            if existing is not None and existing["email_verified"]:
                # The same answer as a new address, so this cannot be used to find accounts
                await send_mail(body.email, "CIVIC-AEGIS account",
                                "You already have a CIVIC-AEGIS account. Sign in, or use Forgot password.")
                return CODE_SENT
            code = await local.issue_code(body.email, local.REGISTER, body.name, hashed)
            if code:
                await mail_code(body.email, code, "finish registering")
        return CODE_SENT

    @router.post("/verify")
    async def verify(body: Verification, request: Request, response: Response):
        require_local_accounts()
        with service_errors():
            pending = await local.check_code(body.email, local.REGISTER, body.code)
            # The password must match too: a second sign-up for this address cannot swap it
            if pending is None or not await local.password_matches(body.password, pending["password_hash"]):
                raise HTTPException(status_code=400, detail=BAD_CODE)
            row = await local.activate(body.email, pending["display_name"], pending["password_hash"])
        return start_session(request, response, row)

    @router.post("/login")
    async def login(body: Credentials, request: Request, response: Response):
        require_local_accounts()
        with service_errors():
            try:
                row = await local.authenticate(body.email, body.password)
            except local.LoginLocked as exc:
                raise HTTPException(status_code=429, detail="Too many wrong passwords. Wait 15 minutes or reset your password.") from exc
        if row is None:
            raise HTTPException(status_code=401, detail="Wrong email or password.")
        return start_session(request, response, row)

    @router.post("/forgot", status_code=202)
    async def forgot(body: EmailOnly):
        require_local_accounts()
        with service_errors():
            row = await local.account(body.email)
            if row is not None and row["email_verified"] and not row["disabled"]:
                code = await local.issue_code(body.email, local.RESET)
                if code:
                    await mail_code(body.email, code, "reset your password")
        return CODE_SENT

    @router.post("/reset")
    async def reset(body: Reset, request: Request, response: Response):
        require_local_accounts()
        with service_errors():
            if await local.check_code(body.email, local.RESET, body.code) is None:
                raise HTTPException(status_code=400, detail=BAD_CODE)
            await local.set_password(body.email, await local.hash_password(body.password))
            row = await local.account(body.email)
        return start_session(request, response, row)

    @router.post("/logout", status_code=204)
    async def logout(request: Request, response: Response):
        response.delete_cookie(local.SESSION_COOKIE, httponly=True, samesite="lax", secure=_secure(request))

    return router
