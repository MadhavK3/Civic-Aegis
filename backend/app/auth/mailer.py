"""Sends one-time codes by SMTP. Without SMTP_HOST the code goes to the server log instead."""
import asyncio
import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import settings

logger = logging.getLogger("auth.mailer")

TIMEOUT_SEC = 15


class MailError(RuntimeError):
    pass


def _deliver(message: EmailMessage):
    context = ssl.create_default_context()
    if settings.SMTP_PORT == 465:
        server = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=TIMEOUT_SEC, context=context)
    else:
        server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=TIMEOUT_SEC)
    with server:
        if settings.SMTP_PORT != 465:
            server.starttls(context=context)
        if settings.SMTP_USER:
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.send_message(message)


async def send_mail(to: str, subject: str, body: str):
    if not settings.SMTP_HOST:
        logger.warning(f"SMTP_HOST is not set, mail not sent. To: {to}. {body}")
        return
    message = EmailMessage()
    message["From"] = settings.SMTP_FROM or settings.SMTP_USER
    message["To"] = to
    message["Subject"] = subject
    message.set_content(body)
    try:
        await asyncio.to_thread(_deliver, message)
    except (OSError, smtplib.SMTPException) as exc:
        logger.error(f"Mail to {to} failed: {type(exc).__name__}: {exc}")
        raise MailError("The email could not be sent. Try again shortly.") from exc
