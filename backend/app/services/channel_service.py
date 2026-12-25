import json
import logging
from collections.abc import Callable, Mapping, Sequence
from hashlib import sha256
from secrets import token_urlsafe

from pydantic import ValidationError

from app.channels.adapter import (
    ChannelAdapter, HandshakeAdapter, Inbound, LinkedAdapter, Outcome, PolledAdapter, RegisteredAdapter, WebhookAdapter,
)
from app.channels.phone import same_number
from app.channels.whatsapp_twilio import NOT_LISTED
from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository, DeliveryRepository
from app.repositories.base import utc_now
from app.repositories.version_repository import VersionRepository
from app.schemas.assistant import MAX_QUESTION
from app.services.settings_service import SettingsService
from app.schemas.channels import (
    CONFIGS, IDENTITY, KEYED, KINDS, WEBHOOKED, ApiKeyResponse, ChannelAdd, ChannelVersion, ChannelResponse,
    ChannelStatus, ServedChannel, ChannelUpdate, GmailConnect, GmailCredentials, MetaConnect, MetaCredentials,
    SlackConnect, SlackCredentials, TelegramConnect, TelegramCredentials, TwilioConnect, TwilioCredentials, WebhookState,
    WidgetAppearance,
    default_config,
)

logger = logging.getLogger(__name__)

UNAVAILABLE = "This assistant is not available."
DAILY_LIMIT = "This channel reached its limit of {:,} answers in 24 hours."
# Answers in 24 hours for one person, so an automatic sender that answers every reply cannot use everyone's share.
PERSON_ANSWERS = 100
PERSON_LIMIT = f"This person reached the limit of {PERSON_ANSWERS} answers in 24 hours."
NO_ADDRESS = "Set ASKBASE_PUBLIC_URL to the HTTPS address of this installation, then connect the number again."
MOVED = "This installation has a new address, so messages no longer arrive. Connect the number again on this page."
NOT_ARRIVING = "Messages to this number do not come to this channel. Connect the number again on this page."
OWN_NUMBER = "Enter a different way to reach a person. This number is the one the assistant answers."


class ChannelService:
    """Where the assistant is offered: each channel's switch and settings. `KeyService` owns the keys."""

    def __init__(self, channels: ChannelRepository, keys: ApiKeyRepository, versions: VersionRepository,
                 settings: SettingsService, deliveries: DeliveryRepository, sender_limit: RateLimiter,
                 channel_limit: RateLimiter, daily_limit: RateLimiter, dispatch: Callable[[str, str], None],
                 adapters: Mapping[str, ChannelAdapter], public_url: str):
        self.channels = channels
        self.keys = keys
        self.versions = versions
        self.settings = settings
        self.deliveries = deliveries
        self.sender_limit = sender_limit
        self.channel_limit = channel_limit
        self.daily_limit = daily_limit
        self.dispatch = dispatch
        self.adapters = adapters
        self.public_url = public_url

    def list(self, org_id: str) -> Sequence[ChannelResponse]:
        """Every channel the organization has, in the page's order: by kind, then name."""
        latest = self.versions.latest_number(org_id)
        keys = self.keys_by_channel(org_id)
        rows = sorted(self.channels.with_activity(org_id), key=lambda item: (KINDS.index(item["kind"]), item["name"]))
        return [self.present(item, latest, keys.get(item["id"], [])) for item in rows]

    def serving(self, org_id: str) -> Sequence[ServedChannel]:
        """Each enabled channel with the version it serves, in the page's order. One query and no keys."""
        rows = sorted(self.channels.enabled_with_latest(org_id),
                      key=lambda item: (KINDS.index(item["kind"]), item["name"]))
        return [ServedChannel(id=item["id"], name=item["name"], kind=item["kind"], pinned=item["version_pin"] is not None,
                              version=item["latest"] if item["version_pin"] is None else item["version_pin"]) for item in rows]

    def get(self, org_id: str, channel_id: str) -> ChannelResponse:
        rows = self.channels.with_activity(org_id, channel_id)
        if not rows:
            raise ServiceError(404, "Channel not found.")
        return self.present(rows[0], self.versions.latest_number(org_id),
                            self.keys_by_channel(org_id).get(channel_id, []))

    def keys_by_channel(self, org_id: str) -> dict[str, Sequence[dict]]:
        grouped: dict[str, list] = {}
        for key in self.keys.list(org_id, active=True):
            grouped.setdefault(key["channel_id"], []).append(key)
        return grouped

    def add(self, org_id: str, body: ChannelAdd) -> ChannelResponse:
        """Adds a channel that needs no credentials. It starts off, with its default settings."""
        item = self.channels.create(org_id, body.kind, body.name, default_config(body.kind), None)
        return self.present(item, self.versions.latest_number(org_id), [])

    def present(self, item: dict, latest: int | None, keys: Sequence[dict]) -> ChannelResponse:
        pin, error, linked = item["version_pin"], self.problem(item), item["kind"] == "whatsapp"
        status: ChannelStatus = "off" if not item["enabled"] else "attention" if error else "connected"
        return ChannelResponse(id=item["id"], kind=item["kind"], name=item["name"], instructions=item["instructions"],
                               enabled=item["enabled"], status=status, config=item["config"],
                               accepts_legacy_embed=bool(item.get("legacy_embed_id")),
                               keys=[ApiKeyResponse(**key) for key in keys] if item["kind"] in KEYED else None,
                               updated_at=item["updated_at"], last_activity_at=item.get("last_activity_at"),
                               version_pin=pin, version=latest if pin is None else pin,
                               error=error, webhook_url=self.webhook_url(item),
                               webhook_state=self.webhook_state(item) if linked else None,
                               registered=item["state"].get("registered", True) if linked else None,
                               endpoint_url=f"{self.public_url}/api/v1/vapi" if item["kind"] == "vapi" and self.public_url else None)

    def problem(self, item: dict) -> str | None:
        """Why a channel needs attention: the last call failed, replies are accepted but not delivered, or messages can no
        longer arrive."""
        moved = MOVED if self.webhook_state(item) == "moved" else None
        return item["state"].get("last_error") or item["state"].get("delivery_error") or moved

    def webhook_state(self, item: dict) -> WebhookState:
        state = item["state"]
        if (linked := state.get("webhook_url")) and linked != self.webhook_url(item):
            return "moved"
        if state.get("webhook_received_at"):
            return "receiving"
        if state.get("webhook_refused_at"):
            return "refused"
        return "verified" if state.get("webhook_verified_at") else "waiting"

    def webhook_url(self, item: dict) -> str | None:
        if item["kind"] not in WEBHOOKED or not self.public_url:
            return None
        return f"{self.public_url}/api/v1/channels/{item['id']}/webhook"

    def resolve_version(self, org_id: str, channel_id: str) -> int | None:
        """The version a channel serves: its pin, or the newest version while it follows latest. This is the only
        place a channel becomes a version number."""
        pin = self.channels.get(org_id, channel_id)["version_pin"]
        return self.versions.latest_number(org_id) if pin is None else pin

    def served_numbers(self, org_id: str) -> set[int]:
        """Every version some channel serves, enabled or not, in two queries however many versions exist."""
        latest = self.versions.latest_number(org_id)
        numbers = {item["version_pin"] if item["version_pin"] is not None else latest
                   for item in self.channels.list(org_id)}
        return {number for number in numbers if number is not None}

    def set_version(self, org_id: str, channel_id: str, body: ChannelVersion) -> ChannelResponse:
        """Pins a channel to a version, or lets it follow the latest again. Checked and written under the
        publication lock, so a delete cannot remove the version in between."""
        with self.settings.publication_lock(org_id):
            if body.version is not None:
                self.versions.get(org_id, body.version)
            self.channels.set_pin(org_id, channel_id, body.version)
        return self.get(org_id, channel_id)

    def update(self, org_id: str, channel_id: str, body: ChannelUpdate) -> ChannelResponse:
        changes = body.model_dump(exclude_unset=True)
        if "config" in changes:
            current = self.channels.get(org_id, channel_id)
            kind = current["kind"]
            if kind in IDENTITY:
                # Each setting is saved on its own and keeps the others. The account belongs to the connection: only
                # connecting again changes it.
                account = {key: current["config"][key] for key in IDENTITY[kind]}
                changes["config"] = {**current["config"], **changes["config"], **account}
            try:
                changes["config"] = CONFIGS[kind](**changes["config"]).model_dump(exclude_unset=kind in ("widget", "web", "gmail", "vapi"))
            except ValidationError as error:
                raise ServiceError(422, error.errors()[0]["msg"].removeprefix("Value error, ")) from None
            if kind == "whatsapp":
                self.require_other_contact(changes["config"])
        if changes.get("enabled") and self.versions.latest_number(org_id) is None:
            self.channels.get(org_id, channel_id)  # Unknown or foreign ids still return 404.
            raise ServiceError(409, "Publish a version before turning a channel on.")
        self.channels.update(org_id, channel_id, changes)
        return self.get(org_id, channel_id)

    def connect_slack(self, org_id: str, body: SlackConnect) -> ChannelResponse:
        """Creates a Slack channel. Both secrets are stored encrypted and are never returned."""
        encrypted = self.settings.providers.encrypt(json.dumps(
            {"bot_token": body.bot_token, "signing_secret": body.signing_secret}))
        item = self.channels.create(org_id, "slack", body.name, {"allowed_users": body.allowed_users}, encrypted)
        return self.present(item, self.versions.latest_number(org_id), [])

    def connect_gmail(self, org_id: str, body: GmailConnect) -> ChannelResponse:
        """Creates a Gmail channel after both logins work. The mailbox cursor starts at the end of the inbox, so mail
        that is already there is never answered. The app password is stored encrypted and never returned. One address
        belongs to one channel of the organization, so one mailbox is never answered twice."""
        adapter = self.adapters.get("gmail")
        if not isinstance(adapter, PolledAdapter):
            raise ServiceError(404, "Channel not found.")
        credentials = {"address": body.address, "app_password": body.app_password}
        adapter.test(credentials)
        _, cursor = adapter.fetch(credentials, None)
        item = self.channels.create(org_id, "gmail", body.name,
                                    {"address": body.address, "allowed_users": body.allowed_users},
                                    self.settings.providers.encrypt(json.dumps(credentials)), {"cursor": cursor})
        return self.present(item, self.versions.latest_number(org_id), [])

    def connect_telegram(self, org_id: str, body: TelegramConnect) -> ChannelResponse:
        """Creates a Telegram channel after Telegram confirms the token. The cursor starts after the newest message, so
        older ones are never answered. A bot this organization already connected is refused before its messages are read:
        reading them here would take them from the channel that answers them."""
        adapter = self.adapters.get("telegram")
        if not isinstance(adapter, PolledAdapter):
            raise ServiceError(404, "Channel not found.")
        credentials = {"bot_token": body.bot_token}
        bot = adapter.test(credentials)
        config = {"bot_id": bot["bot_id"], "username": bot["username"], "allowed_users": body.allowed_users}
        self.channels.require_free(org_id, "telegram", body.name, config)
        _, cursor = adapter.fetch(credentials, None)
        item = self.channels.create(org_id, "telegram", body.name, config,
                                    self.settings.providers.encrypt(json.dumps(credentials)), {"cursor": cursor})
        return self.present(item, self.versions.latest_number(org_id), [])

    @staticmethod
    def require_other_contact(config: dict) -> None:
        if config["contact"].startswith("+") and same_number(config["contact"]) == same_number(config["number"]):
            raise ServiceError(422, OWN_NUMBER)

    def connect_whatsapp(self, org_id: str, body: MetaConnect | TwilioConnect) -> ChannelResponse:
        """Creates a WhatsApp channel after its provider confirms the keys, then tells it where to send the messages. Meta may
        call that address at once, so the channel exists first. A number that could not be linked is still connected: the
        page says what is left to do."""
        adapter = self.linked_adapter("whatsapp")
        if isinstance(body, MetaConnect):
            account = {"provider": "meta", "phone_number_id": body.phone_number_id, "account_id": body.account_id,
                       "verify_token": token_urlsafe(24)}
            credentials = {**account, "access_token": body.access_token, "app_secret": body.app_secret}
        else:
            account = {"provider": "twilio", "account_id": body.account_sid}
            credentials = {**account, "number": body.number, "auth_token": body.auth_token}
        found = adapter.test(credentials)
        config = CONFIGS["whatsapp"](**account, number=found["number"], name=found["name"], contact=body.contact,
                                     allowed_users=body.allowed_users).model_dump()
        self.require_other_contact(config)
        item = self.channels.create(org_id, "whatsapp", body.name, config,
                                    self.settings.providers.encrypt(json.dumps(credentials)),
                                    {"registered": found["registered"]})
        self.try_link(org_id, item, credentials)
        return self.get(org_id, item["id"])

    def linked_adapter(self, kind: str) -> LinkedAdapter:
        adapter = self.adapters.get(kind)
        if not isinstance(adapter, LinkedAdapter):
            raise ServiceError(404, "Channel not found.")
        return adapter

    def try_link(self, org_id: str, item: dict, credentials: dict) -> None:
        try:
            self.link(org_id, item, credentials)
        except ServiceError as error:
            self.record(org_id, item["id"], error.detail)

    def link(self, org_id: str, item: dict, credentials: dict, *, replace: bool = False) -> None:
        url = self.webhook_url(item)
        if url is None:
            raise ServiceError(409, NO_ADDRESS)
        self.linked_adapter(item["kind"]).link(credentials, url, replace=replace)
        self.save_state(org_id, item["id"], {"webhook_url": url, "last_error": None, "last_ok_at": utc_now()})

    def relink(self, org_id: str, channel_id: str) -> ChannelResponse:
        """Links the number again, also when it is linked to another service: a person confirmed that."""
        item = self.channels.get(org_id, channel_id)
        self.linked_adapter(item["kind"])
        self.link(org_id, item, self.credentials(org_id, channel_id), replace=True)
        return self.get(org_id, channel_id)

    def register(self, org_id: str, channel_id: str, pin: str) -> ChannelResponse:
        """Registers the number with the provider. The PIN is passed on and kept nowhere."""
        adapter = self.adapters.get(self.channels.get(org_id, channel_id)["kind"])
        if not isinstance(adapter, RegisteredAdapter):
            raise ServiceError(404, "Channel not found.")
        adapter.register(self.credentials(org_id, channel_id), pin)
        self.save_state(org_id, channel_id, {"registered": True, "last_error": None, "last_ok_at": utc_now()})
        return self.get(org_id, channel_id)

    def replace_credentials(self, org_id: str, channel_id: str,
                            body: SlackCredentials | GmailCredentials | TelegramCredentials | MetaCredentials
                            | TwilioCredentials) -> ChannelResponse:
        """Validate before replacing secrets. The connected account, its cursor and the channel settings stay put."""
        channel = self.channels.get(org_id, channel_id)
        kind = {SlackCredentials: "slack", GmailCredentials: "gmail", TelegramCredentials: "telegram",
                MetaCredentials: "whatsapp", TwilioCredentials: "whatsapp"}[type(body)]
        if channel["kind"] != kind or kind not in self.adapters:
            raise ServiceError(404, "Channel not found.")
        credentials = body.model_dump()
        if kind == "gmail":
            credentials["address"] = channel["config"]["address"]
        if kind == "whatsapp":
            if (channel["config"]["provider"] == "twilio") != isinstance(body, TwilioCredentials):
                raise ServiceError(422, "These keys belong to another provider than this channel’s.")
            # The new keys must reach the number that is connected.
            credentials = {**self.credentials(org_id, channel_id), **credentials}
        identity = self.adapters[kind].test(credentials)
        changes: dict = {"secret": self.settings.providers.encrypt(json.dumps(credentials))}
        if kind == "telegram":
            if identity["bot_id"] != channel["config"]["bot_id"]:
                raise ServiceError(409, "This token belongs to a different bot. Add another channel for that bot.")
            changes["config"] = {"username": identity["username"]}
        self.channels.update(org_id, channel_id, changes)
        if kind == "whatsapp":
            # The keys may be of another Meta app, which does not send this number's messages here yet.
            self.save_state(org_id, channel_id, {
                "registered": identity["registered"], "webhook_verified_at": None, "webhook_received_at": None,
                "webhook_refused_at": None, "delivery_error": None})
            self.try_link(org_id, channel, credentials)
        return self.get(org_id, channel_id)

    def remove(self, org_id: str, channel_id: str) -> None:
        """Deletes a channel with its settings and credentials, its keys and its queued messages. It stops answering at
        once. Visitor history keeps its conversations and the kind of the channel. A linked number is let go first, if
        its provider can be reached."""
        item = self.channels.get(org_id, channel_id)
        adapter, url = self.adapters.get(item["kind"]), self.webhook_url(item)
        if isinstance(adapter, LinkedAdapter) and url:
            try:
                adapter.unlink(self.credentials(org_id, channel_id), url)
            except Exception as error:
                logger.warning("A removed channel could not be unlinked (%s)", type(error).__name__)
        self.channels.delete(org_id, channel_id)

    def record(self, org_id: str, channel_id: str, error: str | None) -> None:
        """Notes the outcome of the last provider call: the channel needs attention until a call succeeds again."""
        self.save_state(org_id, channel_id, {"last_error": error, **({} if error else {"last_ok_at": utc_now()})})

    def save_state(self, org_id: str, channel_id: str, changes: dict) -> None:
        try:
            self.channels.merge_state(org_id, channel_id, changes)
        except ServiceError:
            pass  # The channel was removed meanwhile.

    def polled(self, kind: str) -> Sequence[tuple[str, str]]:
        """The organization and id of each channel of this kind that is connected and on, for the worker's periodic
        check. Empty for a kind whose provider calls AskBase instead."""
        return self.channels.enabled_polled(kind) if isinstance(self.adapters.get(kind), PolledAdapter) else []

    def check(self, org_id: str, channel_id: str) -> int | None:
        """One check of a polled channel: fetch what arrived since the saved cursor and receive each message like any
        push channel. The cursor moves after each message, so a check that stops midway resumes after it, and a message
        fetched twice inserts nothing the second time. A failure is recorded on the channel and leaves the cursor. The
        state is written only when it changes: a quiet channel is checked often. Returns how many messages were queued,
        or None when the provider could not be read."""
        try:
            channel = self.channels.get(org_id, channel_id)
        except ServiceError:
            return 0
        adapter = self.adapters.get(channel["kind"])
        if not isinstance(adapter, PolledAdapter) or not channel["enabled"]:
            return 0
        saved, failure = channel["state"].get("cursor"), channel["state"].get("last_error")
        try:
            messages, cursor = adapter.fetch(self.credentials(org_id, channel_id), saved)
        except ServiceError as error:
            if error.detail != failure:
                self.record(org_id, channel_id, error.detail)
            return None
        queued = 0
        for message in messages:
            queued += self.receive(org_id, channel_id, message) is not None
            if message.cursor:
                self.save_state(org_id, channel_id, {"cursor": message.cursor})
                saved = message.cursor
        if cursor != saved or failure:
            self.save_state(org_id, channel_id, {"cursor": cursor, "last_error": None, "last_ok_at": utc_now()})
        return queued

    def test(self, org_id: str, channel_id: str) -> dict:
        """Asks the provider who the stored credentials belong to. A refusal marks the channel as needing attention."""
        item = self.channels.get(org_id, channel_id)
        adapter = self.adapters.get(item["kind"])
        if adapter is None:
            raise ServiceError(404, "Channel not found.")
        credentials = self.credentials(org_id, channel_id)
        try:
            identity = adapter.test(credentials)
        except ServiceError as error:
            self.record(org_id, channel_id, error.detail)
            raise
        if not isinstance(adapter, LinkedAdapter):
            self.record(org_id, channel_id, None)
            return identity
        url = self.webhook_url(item)
        # Twilio does not list its sandbox, so only a message that arrived shows that the address is right.
        unlisted = identity.get("unlisted", False)
        connected = url is not None and (self.webhook_state(item) == "receiving" if unlisted else identity["address"] == url)
        self.record(org_id, channel_id, None if connected else NO_ADDRESS if not url else NOT_LISTED if unlisted else NOT_ARRIVING)
        self.save_state(org_id, channel_id, {"registered": identity["registered"], **({"webhook_url": url} if connected else {})})
        return {**identity, "connected": connected}

    def handshake(self, channel_id: str, params: Mapping[str, str]) -> str:
        """A provider checking the channel's address. Every refusal looks the same, so it tells nothing about a channel."""
        found = self.channels.locate(channel_id)
        adapter = self.adapters.get(found[1]) if found else None
        if found is None or not isinstance(adapter, HandshakeAdapter):
            raise ServiceError(403, UNAVAILABLE)
        org_id = found[0]
        challenge = adapter.handshake(self.credentials(org_id, channel_id), params)
        item = self.channels.get(org_id, channel_id)
        url = self.webhook_url(item)
        if not item["state"].get("webhook_verified_at") or item["state"].get("webhook_url") != url:
            self.save_state(org_id, channel_id, {"webhook_verified_at": utc_now(), "webhook_url": url})
        return challenge

    def webhook(self, channel_id: str, headers: Mapping[str, str], body: bytes) -> dict | str:
        """A request from a provider to a channel's own URL. The adapter verifies it against the raw body before
        anything is parsed, stored or queued. Returns what the provider is answered: JSON, or a string of XML."""
        found = self.channels.locate(channel_id)
        adapter = self.adapters.get(found[1]) if found else None
        if found is None or not isinstance(adapter, WebhookAdapter) or found[1] not in WEBHOOKED:
            raise ServiceError(404, "Channel not found.")
        org_id = found[0]
        item = self.channels.get(org_id, channel_id)
        url = self.webhook_url(item)
        try:
            result = adapter.receive(self.credentials(org_id, channel_id), headers, body, url)
        except ServiceError as error:
            if error.status_code == 401 and isinstance(adapter, LinkedAdapter):
                self.note_refused(org_id, item)
            raise
        if result.challenge is not None:
            return {"challenge": result.challenge}
        if result.received and isinstance(adapter, LinkedAdapter) and self.webhook_state(item) != "receiving":
            self.save_state(org_id, channel_id, {"webhook_received_at": utc_now(), "webhook_url": url})
        if result.messages and item["enabled"] and self.resolve_version(org_id, channel_id) is not None:
            # One request can hold hundreds, so the channel is read once. The worker checks it again before it answers.
            for message in result.messages:
                self.accept(org_id, item, message)
        for outcome in result.outcomes:
            self.settle(org_id, item, outcome)
        return result.acknowledgement or {}

    def note_refused(self, org_id: str, item: dict) -> None:
        """A wrong secret would otherwise look like nothing ever arrived. Anyone can send a badly signed request, so it is
        noted once, only before the first good message, and changes nothing else."""
        if self.webhook_state(item) in ("waiting", "verified"):
            self.save_state(org_id, item["id"], {"webhook_refused_at": utc_now()})

    def settle(self, org_id: str, item: dict, outcome: Outcome) -> None:
        """News of a reply the provider had accepted. A problem of the account stays until a reply is really delivered."""
        if not outcome.delivered:
            self.deliveries.undelivered(org_id, item["id"], outcome.message_id, outcome.reason)
        problem = item["state"].get("delivery_error")
        if outcome.delivered and problem:
            self.save_state(org_id, item["id"], {"delivery_error": None})
            item["state"]["delivery_error"] = None
        elif not outcome.delivered and outcome.account and outcome.reason != problem:
            self.save_state(org_id, item["id"], {"delivery_error": outcome.reason})
            item["state"]["delivery_error"] = outcome.reason

    def channel(self, org_id: str, channel_id: str) -> dict:
        """The stored channel without its secret, for the services that answer through it."""
        return self.channels.get(org_id, channel_id)

    def kind_of(self, org_id: str, channel_id: str) -> str:
        return self.channel(org_id, channel_id)["kind"]

    def is_enabled(self, org_id: str, channel_id: str) -> bool:
        try:
            return self.channels.get(org_id, channel_id)["enabled"]
        except ServiceError:
            return False

    def receive(self, org_id: str, channel_id: str, message: Inbound) -> str | None:
        """One verified message for a channel that is on and has a version to answer from. Returns what `accept` does."""
        try:
            channel = self.channels.get(org_id, channel_id)
        except ServiceError:
            return None
        if not channel["enabled"] or self.resolve_version(org_id, channel_id) is None:
            return None
        return self.accept(org_id, channel, message)

    def accept(self, org_id: str, channel: dict, message: Inbound) -> str | None:
        """Accepts one verified message from a push channel: filter, dedupe, queue. Nothing is stored and no model is
        called for a message the channel ignores. Returns the queued delivery's id, or None when it was ignored or
        this event id was already received."""
        channel_id = channel["id"]
        # Only a kind with an adapter can deliver a reply, so nothing else is ever queued.
        if channel["kind"] not in self.adapters:
            return None
        text = message.text.strip()
        allowed = channel["config"].get("allowed_users", [])
        # An empty list answers everyone who can reach the channel; a list limits it to those senders.
        if message.bot or (allowed and not self.permitted(message, allowed)) or not text or len(text) > MAX_QUESTION:
            return None
        reply = message.reply
        if answered := channel["config"].get("answer_addresses"):
            # Only mail written to one of these addresses, answered from the one the sender used.
            address = next((item for item in message.recipients if item in answered), None)
            if address is None or message.sender in answered:
                return None
            reply = {**(reply or {}), "from": address}
        if reply and (name := channel["config"].get("sender_name")):
            reply = {**reply, "from_name": name}
        try:
            self.sender_limit.hit(f"channel:{channel_id}", message.sender)
            self.channel_limit.hit("channel", channel_id)
        except ServiceError as error:
            if error.status_code != 429:
                raise  # Nothing was counted, so the message is not dropped: the provider sends it again.
            return None
        delivery_id = self.deliveries.insert(org_id, channel_id, external_id=message.external_id,
                                             thread_key=message.thread_key, sender=message.sender, question=text,
                                             reply=reply)
        if delivery_id is not None:
            self.dispatch(org_id, delivery_id)
        return delivery_id

    @staticmethod
    def permitted(message: Inbound, allowed: Sequence[str]) -> bool:
        """On the allow list: the sender itself, its public name or phone number, or for an email sender its `@domain`."""
        sender = message.sender
        if message.handle.startswith("+"):
            return same_number(message.handle) in map(same_number, allowed)
        return sender in allowed or message.handle in allowed or ("@" in sender and "@" + sender.rpartition("@")[2] in allowed)

    def count_answer(self, channel: dict, sender: str) -> None:
        """Counts one answer before it is written, on a kind with a daily limit. The person comes first, so someone over
        their own limit uses none of the channel's."""
        org_id, channel_id = channel["org_id"], channel["id"]
        if "daily_limit" not in channel["config"]:
            return
        limit = channel["config"]["daily_limit"]
        person = f"{channel_id}:{sha256(sender.encode()).hexdigest()}"
        for scope, caller, most, reason in (("person-day", person, PERSON_ANSWERS, PERSON_LIMIT),
                                            ("channel-day", channel_id, limit, DAILY_LIMIT.format(limit or 0))):
            if most is None:
                continue
            try:
                self.daily_limit.hit(scope, caller, most)
            except ServiceError as error:
                if error.status_code != 429:
                    raise
                if scope == "channel-day" and channel["state"].get("last_error") != reason:
                    self.record(org_id, channel_id, reason)
                raise ServiceError(429, reason) from None

    def credentials(self, org_id: str, channel_id: str) -> dict:
        """The channel's decrypted credentials, for sending only. They never leave the delivery worker."""
        encrypted = self.channels.secret(org_id, channel_id)
        return json.loads(self.settings.providers.decrypt(encrypted)) if encrypted else {}

    def browser_org(self, channel_id: str, kind: str) -> str:
        found = self.channels.locate(channel_id)
        if kind not in ("web", "widget") or found is None or found[1] != kind:
            raise ServiceError(404, UNAVAILABLE)
        return found[0]

    def widget_frame(self, address: str) -> tuple[str, str] | None:
        frame = self.channels.widget_frame(address)
        if not frame:
            return None
        channel_id, origins, _ = frame
        return channel_id, " ".join(["'self'", *origins])

    def widget_launcher(self, address: str) -> dict:
        """Only these presets and bounded sizes may cross origins before the visitor opens the frame."""
        frame = self.channels.widget_frame(address)
        if not frame or not frame[2]:
            return {}
        return WidgetAppearance.model_validate(frame[2]).model_dump(
            include={"color", "icon", "side", "shape", "spacing", "button_radius", "panel_radius"})
