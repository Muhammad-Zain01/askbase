"""What a push channel provides. An adapter only speaks the provider's protocol: business rules (who may ask,
limits, deduplication, which version answers) live in the services."""
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from app.core.errors import ServiceError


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
    # What the reply needs besides the thread key (email: recipient and their name, subject and message ids). Stored with
    # the delivery.
    reply: dict | None = None
    # A polled channel's position once this message is handled, so a check that stops midway resumes after it.
    cursor: dict | None = None
    # The addresses an email was written to (To, then Cc), lowercased. Empty for other channels.
    recipients: tuple[str, ...] = ()
    # The sender's public name on the channel (Telegram's `@username`), lowercased. Only the allow list reads it: it can
    # change hands, so `sender` is what history keeps.
    handle: str = ""


@dataclass(frozen=True, slots=True)
class Webhook:
    """What a verified provider request asks for: an echo of its handshake, a message, or nothing."""

    challenge: str | None = None
    message: Inbound | None = None


class ReplyRefused(ServiceError):
    """The provider refused this one reply, for example to a person who blocked the bot. The connection itself works, so
    the channel does not need attention."""


class ChannelAdapter(Protocol):
    """What every push channel does: check its credentials, and send a reply."""

    def test(self, credentials: dict) -> dict[str, str]:
        """Asks the provider who the credentials belong to. Raises `ServiceError` with application-owned text."""

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> None:
        """Posts the reply. `reply` is what `Inbound.reply` carried, for a channel that needs it. Raises `ServiceError`
        with application-owned text when the provider refuses it."""


@runtime_checkable
class WebhookAdapter(ChannelAdapter, Protocol):
    """A channel whose provider calls AskBase, at the channel's own URL."""

    def receive(self, credentials: dict, headers: Mapping[str, str], body: bytes) -> Webhook:
        """Verifies the request against the raw body, then parses it. Raises `ServiceError` 401 when the signature
        fails, before anything is read from the body, and 400 when a verified body is malformed."""


@runtime_checkable
class TypingAdapter(ChannelAdapter, Protocol):
    """A channel that can show the person that a reply is being written."""

    def typing(self, credentials: dict, thread_key: str) -> None:
        """Shows it for a few seconds, or until the reply arrives."""


@runtime_checkable
class PolledAdapter(ChannelAdapter, Protocol):
    """A channel AskBase checks for new messages, so it needs no public address."""

    def fetch(self, credentials: dict, cursor: dict | None) -> tuple[list[Inbound], dict]:
        """The messages that arrived after `cursor`, oldest first, and the cursor to continue from: the same one while
        nothing arrived. Without a cursor, or when a mailbox was rebuilt, it returns nothing and a cursor at the
        current end, so older messages are never answered. Raises `ServiceError` with application-owned text."""
