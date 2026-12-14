"""
How a message reaches a phone. AWS: End User Messaging SMS and Voice v2
SendVoiceMessage (Polly text-to-speech). Locally: nothing is dialled, the call is logged.
"""
import asyncio
import logging
import uuid
from typing import Dict, Optional, Protocol

from app.aws.clients import aws_client
from app.aws.settings import AwsSettings, aws_settings

logger = logging.getLogger("notify")


class Notifier(Protocol):
    async def call(self, phone_e164: str, text: str, context: Optional[Dict[str, str]] = None) -> str:
        """Places a voice call; returns the provider message id. Raises on failure."""


class LogNotifier:
    """Local development. Verification codes are printed so a developer can finish the flow."""

    def __init__(self):
        self.sent = []

    async def call(self, phone_e164: str, text: str, context: Optional[Dict[str, str]] = None) -> str:
        message_id = f"local-{uuid.uuid4()}"
        self.sent.append((phone_e164, text))
        logger.info(f"[no calls in local mode] would call ***{phone_e164[-4:]}: {text}")
        return message_id


class VoiceNotifier:
    def __init__(self, config: AwsSettings, client=None):
        self.config = config
        self._client = client

    @property
    def client(self):
        if self._client is None:
            self._client = aws_client("pinpoint-sms-voice-v2")
        return self._client

    def _send(self, phone_e164: str, text: str, context: Optional[Dict[str, str]]) -> str:
        request = {
            "DestinationPhoneNumber": phone_e164,
            "OriginationIdentity": self.config.voice_origination_identity,
            "MessageBody": text,
            "MessageBodyTextType": "TEXT",
            "VoiceId": self.config.voice_id,
        }
        if self.config.voice_configuration_set:
            request["ConfigurationSetName"] = self.config.voice_configuration_set
        if context:
            request["Context"] = context
        return self.client.send_voice_message(**request)["MessageId"]

    async def call(self, phone_e164: str, text: str, context: Optional[Dict[str, str]] = None) -> str:
        return await asyncio.to_thread(self._send, phone_e164, text, context)


_notifier: Optional[Notifier] = None


def get_notifier() -> Notifier:
    global _notifier
    if _notifier is None:
        _notifier = VoiceNotifier(aws_settings) if aws_settings.calls_enabled else LogNotifier()
    return _notifier


def set_notifier(notifier: Optional[Notifier]):
    global _notifier
    _notifier = notifier
