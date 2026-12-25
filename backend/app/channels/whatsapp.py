"""One WhatsApp channel, connected through Meta or through Twilio. Nothing else knows there are two."""
from collections.abc import Mapping

from app.channels.adapter import Webhook
from app.channels.whatsapp_meta import UNVERIFIED, WhatsAppMetaAdapter
from app.channels.whatsapp_twilio import WhatsAppTwilioAdapter
from app.core.errors import ServiceError


class WhatsAppAdapter:
    typing_seconds = WhatsAppMetaAdapter.typing_seconds

    def __init__(self, meta: WhatsAppMetaAdapter | None = None, twilio: WhatsAppTwilioAdapter | None = None):
        self.meta = meta or WhatsAppMetaAdapter()
        self.twilio = twilio or WhatsAppTwilioAdapter()

    def of(self, credentials: dict) -> WhatsAppMetaAdapter | WhatsAppTwilioAdapter:
        return self.twilio if credentials["provider"] == "twilio" else self.meta

    def receive(self, credentials: dict, headers: Mapping[str, str], body: bytes, url: str | None = None) -> Webhook:
        return self.of(credentials).receive(credentials, headers, body, url)

    def test(self, credentials: dict) -> dict:
        return self.of(credentials).test(credentials)

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> tuple[str, ...]:
        return self.of(credentials).send(credentials, thread_key, text, reply)

    def link(self, credentials: dict, url: str, *, replace: bool = False) -> None:
        self.of(credentials).link(credentials, url, replace=replace)

    def unlink(self, credentials: dict, url: str) -> None:
        self.of(credentials).unlink(credentials, url)

    # Only Meta checks an address first, registers a number with a PIN and shows typing.

    def handshake(self, credentials: dict, params: Mapping[str, str]) -> str:
        if self.of(credentials) is not self.meta:
            raise ServiceError(403, UNVERIFIED)
        return self.meta.handshake(credentials, params)

    def register(self, credentials: dict, pin: str) -> None:
        if self.of(credentials) is not self.meta:
            raise ServiceError(404, "Channel not found.")
        self.meta.register(credentials, pin)

    def typing(self, credentials: dict, thread_key: str, reply: dict | None = None) -> None:
        if self.of(credentials) is self.meta:
            self.meta.typing(credentials, thread_key, reply)
