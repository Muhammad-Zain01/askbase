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
class Outcome:
    """What a provider says later about a reply it had accepted."""

    # The provider's id for the sent message, as `send` returned it.
    message_id: str
    delivered: bool
    # Application-owned text for one that failed.
    reason: str = ""
    # The whole account is affected, so the channel needs attention.
    account: bool = False


@dataclass(frozen=True, slots=True)
class Webhook:
    """What a verified provider request holds: a handshake to echo, any number of messages, news of earlier replies, or
    nothing."""

    challenge: str | None = None
    messages: tuple[Inbound, ...] = ()
    outcomes: tuple[Outcome, ...] = ()
    # Someone wrote to this very account, whether or not the message is one AskBase answers.
    received: bool = False
    # What to answer the provider with, as XML. None answers with JSON.
    acknowledgement: str | None = None


class ReplyRefused(ServiceError):
    """The provider refused this one reply, for example to a person who blocked the bot. The connection itself works, so
    the channel does not need attention."""


class ChannelAdapter(Protocol):
    """What every push channel does: check its credentials, and send a reply."""

    def test(self, credentials: dict) -> dict:
        """Asks the provider who the credentials belong to. Raises `ServiceError` with application-owned text."""

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> tuple[str, ...] | None:
        """Posts the reply. `reply` is what `Inbound.reply` carried, for a channel that needs it. Returns the provider's
        ids of the sent messages when it reports on them later. Raises `ServiceError` with application-owned text when the
        provider refuses it."""


@runtime_checkable
class WebhookAdapter(ChannelAdapter, Protocol):
    """A channel whose provider calls AskBase, at the channel's own URL."""

    def receive(self, credentials: dict, headers: Mapping[str, str], body: bytes, url: str | None = None) -> Webhook:
        """Verifies the request against the raw body, then parses it. `url` is the channel's public address, for a provider
        that signs it. Raises `ServiceError` 401 when the signature fails, before anything is read from the body, and 400
        when a verified body is malformed."""


@runtime_checkable
class HandshakeAdapter(WebhookAdapter, Protocol):
    """A provider that checks the address with a GET before it uses it."""

    def handshake(self, credentials: dict, params: Mapping[str, str]) -> str:
        """The text to answer with. Raises `ServiceError` when the request does not hold the channel's own token."""


@runtime_checkable
class LinkedAdapter(WebhookAdapter, Protocol):
    """A provider that can be told where to send an account's messages. Its `test` also returns `registered`, and that
    address as `address`."""

    def link(self, credentials: dict, url: str, *, replace: bool = False) -> None:
        """Points the account at `url`. Raises 409 when it points at another service, unless `replace`."""

    def unlink(self, credentials: dict, url: str) -> None:
        """Lets go of the account, only while it still points at `url`."""


@runtime_checkable
class RegisteredAdapter(ChannelAdapter, Protocol):
    """A provider where an account must be registered with a PIN before it can send."""

    def register(self, credentials: dict, pin: str) -> None:
        """Registers it. The provider counts the tries, so this is asked once."""


@runtime_checkable
class TypingAdapter(ChannelAdapter, Protocol):
    """A channel that can show the person that a reply is being written."""

    # How long to wait before showing it again.
    typing_seconds: float

    def typing(self, credentials: dict, thread_key: str, reply: dict | None = None) -> None:
        """Shows it for a few seconds, or until the reply arrives. `reply` is what `Inbound.reply` carried."""


@runtime_checkable
class PolledAdapter(ChannelAdapter, Protocol):
    """A channel AskBase checks for new messages, so it needs no public address."""

    def fetch(self, credentials: dict, cursor: dict | None) -> tuple[list[Inbound], dict]:
        """The messages that arrived after `cursor`, oldest first, and the cursor to continue from: the same one while
        nothing arrived. Without a cursor, or when a mailbox was rebuilt, it returns nothing and a cursor at the
        current end, so older messages are never answered. Raises `ServiceError` with application-owned text."""
