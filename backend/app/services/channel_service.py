import json
from collections.abc import Callable, Mapping, Sequence

from pydantic import ValidationError

from app.channels.adapter import ChannelAdapter, Inbound, PolledAdapter, WebhookAdapter
from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.security import digest_of, new_secret
from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository, DeliveryRepository
from app.repositories.base import utc_now
from app.repositories.version_repository import VersionRepository
from app.schemas.assistant import MAX_QUESTION
from app.services.settings_service import SettingsService
from app.schemas.channels import (
    CONFIGS, IDENTITY, KINDS, WEBHOOKED, ApiKeyCreated, ApiKeyResponse, ChannelAdd, ChannelVersion, ChannelResponse,
    ChannelStatus, ServedChannel, ChannelUpdate, GmailConnect, GmailCredentials, SlackConnect, SlackCredentials,
    TelegramConnect, TelegramCredentials, WidgetAppearance,
    default_config,
)

UNAVAILABLE = "This assistant is not available."
KEY_PREFIX = "ab_"
SHOWN_CHARS = 10


def status_of(item: dict) -> ChannelStatus:
    if not item["enabled"]:
        return "off"
    return "attention" if item["state"].get("last_error") else "connected"


class ChannelService:
    """Where the assistant is offered: each channel's switch and settings, and each API channel's keys."""

    def __init__(self, channels: ChannelRepository, keys: ApiKeyRepository, versions: VersionRepository,
                 settings: SettingsService, deliveries: DeliveryRepository, sender_limit: RateLimiter,
                 channel_limit: RateLimiter, dispatch: Callable[[str, str], None],
                 adapters: Mapping[str, ChannelAdapter], public_url: str):
        self.channels = channels
        self.keys = keys
        self.versions = versions
        self.settings = settings
        self.deliveries = deliveries
        self.sender_limit = sender_limit
        self.channel_limit = channel_limit
        self.dispatch = dispatch
        self.adapters = adapters
        self.public_url = public_url

    def list(self, org_id: str) -> Sequence[ChannelResponse]:
        """Every channel the organization has, in the page's order: by kind, then name."""
        latest = self.versions.latest_number(org_id)
        keys = self.keys.list(org_id)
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
                            self.keys.list(org_id).get(channel_id, []))

    def add(self, org_id: str, body: ChannelAdd) -> ChannelResponse:
        """Adds a channel that needs no credentials. It starts off, with its default settings."""
        item = self.channels.create(org_id, body.kind, body.name, default_config(body.kind), None)
        return self.present(item, self.versions.latest_number(org_id), [])

    def present(self, item: dict, latest: int | None, keys: Sequence[dict]) -> ChannelResponse:
        pin = item["version_pin"]
        return ChannelResponse(id=item["id"], kind=item["kind"], name=item["name"], instructions=item["instructions"],
                               enabled=item["enabled"], status=status_of(item), config=item["config"],
                               accepts_legacy_embed=bool(item.get("legacy_embed_id")),
                               keys=[ApiKeyResponse(**key) for key in keys] if item["kind"] == "api" else None,
                               updated_at=item["updated_at"], last_activity_at=item.get("last_activity_at"),
                               version_pin=pin, version=latest if pin is None else pin,
                               error=item["state"].get("last_error"), webhook_url=self.webhook_url(item))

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
                changes["config"] = CONFIGS[kind](**changes["config"]).model_dump(exclude_unset=kind in ("widget", "web", "gmail"))
            except ValidationError as error:
                raise ServiceError(422, error.errors()[0]["msg"].removeprefix("Value error, ")) from None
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

    def replace_credentials(self, org_id: str, channel_id: str,
                            body: SlackCredentials | GmailCredentials | TelegramCredentials) -> ChannelResponse:
        """Validate before replacing secrets. The connected account, its cursor and the channel settings stay put."""
        channel = self.channels.get(org_id, channel_id)
        kind = {SlackCredentials: "slack", GmailCredentials: "gmail", TelegramCredentials: "telegram"}[type(body)]
        if channel["kind"] != kind or kind not in self.adapters:
            raise ServiceError(404, "Channel not found.")
        credentials = body.model_dump()
        if kind == "gmail":
            credentials["address"] = channel["config"]["address"]
        identity = self.adapters[kind].test(credentials)
        changes: dict = {"secret": self.settings.providers.encrypt(json.dumps(credentials))}
        if kind == "telegram":
            if identity["bot_id"] != channel["config"]["bot_id"]:
                raise ServiceError(409, "This token belongs to a different bot. Add another channel for that bot.")
            changes["config"] = {"username": identity["username"]}
        self.channels.update(org_id, channel_id, changes)
        return self.get(org_id, channel_id)

    def remove(self, org_id: str, channel_id: str) -> None:
        """Deletes a channel with its settings and credentials, its keys and its queued messages. It stops answering at
        once. Visitor history keeps its conversations and the kind of the channel."""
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

    def test(self, org_id: str, channel_id: str) -> dict[str, str]:
        """Asks the provider who the stored credentials belong to. A refusal marks the channel as needing attention."""
        adapter = self.adapters.get(self.channels.get(org_id, channel_id)["kind"])
        if adapter is None:
            raise ServiceError(404, "Channel not found.")
        credentials = self.credentials(org_id, channel_id)
        try:
            identity = adapter.test(credentials)
        except ServiceError as error:
            self.record(org_id, channel_id, error.detail)
            raise
        self.record(org_id, channel_id, None)
        return identity

    def webhook(self, channel_id: str, headers: Mapping[str, str], body: bytes) -> dict:
        """A request from a provider to a channel's own URL. The adapter verifies it against the raw body before
        anything is parsed, stored or queued."""
        found = self.channels.locate(channel_id)
        adapter = self.adapters.get(found[1]) if found else None
        if found is None or not isinstance(adapter, WebhookAdapter) or found[1] not in WEBHOOKED:
            raise ServiceError(404, "Channel not found.")
        org_id = found[0]
        result = adapter.receive(self.credentials(org_id, channel_id), headers, body)
        if result.challenge is not None:
            return {"challenge": result.challenge}
        if result.message is not None:
            self.receive(org_id, channel_id, result.message)
        return {}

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
        """Accepts one verified message from a push channel: filter, dedupe, queue. Nothing is stored and no model is
        called for a message the channel ignores. Returns the queued delivery's id, or None when it was ignored or
        this event id was already received."""
        try:
            channel = self.channels.get(org_id, channel_id)
        except ServiceError:
            return None
        # Only a kind with an adapter can deliver a reply, so nothing else is ever queued.
        if channel["kind"] not in self.adapters:
            return None
        text = message.text.strip()
        allowed = channel["config"].get("allowed_users", [])
        # An empty list answers everyone who can reach the channel; a list limits it to those senders.
        if (not channel["enabled"] or message.bot or not (not allowed or self.permitted(message, allowed))
                or not text or len(text) > MAX_QUESTION or self.resolve_version(org_id, channel_id) is None):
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
        except ServiceError:
            return None
        delivery_id = self.deliveries.insert(org_id, channel_id, external_id=message.external_id,
                                             thread_key=message.thread_key, sender=message.sender, question=text,
                                             reply=reply)
        if delivery_id is not None:
            self.dispatch(org_id, delivery_id)
        return delivery_id

    @staticmethod
    def permitted(message: Inbound, allowed: Sequence[str]) -> bool:
        """On the allow list: the sender itself, its public name, or for an email sender its `@domain`."""
        sender = message.sender
        return sender in allowed or message.handle in allowed or ("@" in sender and "@" + sender.rpartition("@")[2] in allowed)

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

    def create_key(self, org_id: str, channel_id: str, name: str) -> ApiKeyCreated:
        if self.channels.get(org_id, channel_id)["kind"] != "api":
            raise ServiceError(404, "Channel not found.")  # Keys belong to API channels.
        key = new_secret(KEY_PREFIX)
        item = self.keys.create(org_id, channel_id, name, key[:SHOWN_CHARS], digest_of(key))
        return ApiKeyCreated(**item, key=key)

    def delete_key(self, org_id: str, channel_id: str, key_id: str) -> None:
        self.keys.delete(org_id, channel_id, key_id)

    def channel_of_key(self, key: str) -> tuple[str, str] | None:
        """The organization and API channel a key answers through."""
        return self.keys.channel_of(digest_of(key))
