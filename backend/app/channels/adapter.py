"""What a push channel provides. An adapter only speaks the provider's protocol: business rules (who may ask,
limits, deduplication, which release answers) live in the services."""
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class Inbound:
    """One message a provider delivered, already verified and parsed by its adapter."""

    # The provider's id for this event. Retries carry the same id.
    external_id: str
    # The provider's conversation: a thread, or the direct-message channel.
    thread_key: str
    sender: str
    text: str
    # True for messages written by a bot, including this assistant.
    bot: bool = False


@dataclass(frozen=True, slots=True)
class Webhook:
    """What a verified provider request asks for: an echo of its handshake, a message, or nothing."""

    challenge: str | None = None
    message: Inbound | None = None


class ChannelAdapter(Protocol):
    def receive(self, credentials: dict, headers: Mapping[str, str], body: bytes) -> Webhook:
        """Verifies the request against the raw body, then parses it. Raises `ServiceError` 401 when the signature
        fails, before anything is read from the body, and 400 when a verified body is malformed."""

    def test(self, credentials: dict) -> dict[str, str]:
        """Asks the provider who the credentials belong to. Raises `ServiceError` with application-owned text."""

    def send(self, credentials: dict, thread_key: str, text: str) -> None:
        """Posts the reply. Raises `ServiceError` with application-owned text when the provider refuses it."""
