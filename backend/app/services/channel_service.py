import json
from collections.abc import Callable, Mapping

from pydantic import ValidationError

from app.channels.adapter import ChannelAdapter, Inbound
from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.security import digest_of, new_secret
from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository, DeliveryRepository
from app.repositories.base import utc_now
from app.repositories.release_repository import ReleaseRepository
from app.schemas.assistant import MAX_QUESTION
from app.services.settings_service import SettingsService
from app.schemas.channels import (
    CONFIGS, CONNECTED, KINDS, ApiKeyCreated, ApiKeyResponse, ChannelRelease, ChannelResponse, ChannelStatus,
    ChannelTest, ChannelUpdate, SlackConnect, default_config,
)

KEY_PREFIX = "ab_"
SHOWN_CHARS = 10


NO_USERS = "Slack needs at least one allowed Slack user to be on."


def status_of(item: dict) -> ChannelStatus:
    if item["kind"] in CONNECTED and not item["has_secret"]:
        return "setup"
    if not item["enabled"]:
        return "off"
    return "attention" if item["state"].get("last_error") else "connected"


class ChannelService:
    """Where the assistant is offered: each channel's switch and settings, and the response API's keys."""

    def __init__(self, channels: ChannelRepository, keys: ApiKeyRepository, releases: ReleaseRepository,
                 settings: SettingsService, deliveries: DeliveryRepository, sender_limit: RateLimiter,
                 channel_limit: RateLimiter, dispatch: Callable[[str, str], None],
                 adapters: Mapping[str, ChannelAdapter], public_url: str):
        self.channels = channels
        self.keys = keys
        self.releases = releases
        self.settings = settings
        self.deliveries = deliveries
        self.sender_limit = sender_limit
        self.channel_limit = channel_limit
        self.dispatch = dispatch
        self.adapters = adapters
        self.public_url = public_url

    def list(self, org_id: str) -> list[ChannelResponse]:
        rows = {item["kind"]: item for item in self.channels.list(org_id)}
        latest = self.releases.latest_number(org_id)
        # A channel that is connected on demand is listed before it is, so it can be set up.
        return [self.present(org_id, rows.get(kind) or self.unconnected(kind), latest)
                for kind in KINDS if kind in rows or kind in CONNECTED]

    @staticmethod
    def unconnected(kind: str) -> dict:
        return {"id": None, "kind": kind, "enabled": False, "config": default_config(kind), "state": {},
                "has_secret": False, "release_pin": None, "updated_at": None}

    def present(self, org_id: str, item: dict, latest: int | None) -> ChannelResponse:
        keys = [ApiKeyResponse(**key) for key in self.keys.list(org_id)] if item["kind"] == "api" else None
        pin = item["release_pin"]
        return ChannelResponse(kind=item["kind"], enabled=item["enabled"], status=status_of(item),
                               config=item["config"], keys=keys, updated_at=item["updated_at"],
                               release_pin=pin, release=latest if pin is None else pin,
                               error=item["state"].get("last_error"), webhook_url=self.webhook_url(item))

    def webhook_url(self, item: dict) -> str | None:
        if item["kind"] not in CONNECTED or item["id"] is None or not self.public_url:
            return None
        return f"{self.public_url}/api/v1/channels/{item['id']}/webhook"

    def serving(self, org_id: str, kind: str) -> tuple[int | None, bool]:
        """The release a channel serves and whether it is pinned: the pin, or the newest release while the channel
        follows latest. This is the only place a channel becomes a release number."""
        pin = self.channels.get(org_id, kind)["release_pin"]
        return (self.releases.latest_number(org_id) if pin is None else pin), pin is not None

    def resolve_release(self, org_id: str, kind: str) -> int | None:
        return self.serving(org_id, kind)[0]

    def served_numbers(self, org_id: str) -> set[int]:
        """Every release some channel serves, enabled or not, in two queries however many releases exist."""
        latest = self.releases.latest_number(org_id)
        numbers = {item["release_pin"] if item["release_pin"] is not None else latest
                   for item in self.channels.list(org_id)}
        return {number for number in numbers if number is not None}

    def set_release(self, org_id: str, kind: str, body: ChannelRelease) -> ChannelResponse:
        """Pins a channel to a release, or lets it follow the latest again. Checked and written under the
        publication lock, so a delete cannot remove the release in between."""
        with self.settings.publication_lock(org_id):
            if body.release is not None:
                self.releases.get(org_id, body.release)
            item = self.channels.set_pin(org_id, kind, body.release)
        return self.present(org_id, item, self.releases.latest_number(org_id))

    def update(self, org_id: str, kind: str, body: ChannelUpdate) -> ChannelResponse:
        changes = body.model_dump(exclude_unset=True)
        if "config" in changes:
            try:
                changes["config"] = CONFIGS[kind](**changes["config"]).model_dump()
            except ValidationError as error:
                raise ServiceError(422, error.errors()[0]["msg"].removeprefix("Value error, ")) from None
        if changes.get("enabled") and self.releases.latest_number(org_id) is None:
            raise ServiceError(409, "Publish a release before turning a channel on.")
        if kind == "slack":
            current = self.channels.get(org_id, kind)
            if changes.get("enabled", current["enabled"]) and not changes.get("config", current["config"])["allowed_users"]:
                raise ServiceError(422, NO_USERS)
        return self.present(org_id, self.channels.update(org_id, kind, changes), self.releases.latest_number(org_id))

    def connect_slack(self, org_id: str, body: SlackConnect) -> ChannelResponse:
        """Creates the Slack row. Both secrets are stored encrypted and are never returned."""
        encrypted = self.settings.providers.encrypt(json.dumps(
            {"bot_token": body.bot_token, "signing_secret": body.signing_secret}))
        item = self.channels.create(org_id, "slack", {"allowed_users": body.allowed_users}, encrypted)
        return self.present(org_id, item, self.releases.latest_number(org_id))

    def disconnect(self, org_id: str, kind: str) -> None:
        """Deletes a connected channel with its credentials. Visitors history keeps its channel name."""
        self.channels.delete(org_id, kind)

    def record(self, org_id: str, kind: str, error: str | None) -> None:
        """Notes the outcome of the last provider call: the row needs attention until a call succeeds again."""
        try:
            state = self.channels.get(org_id, kind)["state"]
            changed = {"last_error": error, **({} if error else {"last_ok_at": utc_now()})}
            self.channels.update(org_id, kind, {"state": {**state, **changed}})
        except ServiceError:
            pass  # The channel was disconnected meanwhile.

    def test(self, org_id: str, kind: str) -> ChannelTest:
        """Asks the provider who the stored credentials belong to. A refusal marks the row as needing attention."""
        adapter = self.adapters.get(kind)
        if adapter is None:
            raise ServiceError(404, "Channel not found.")
        credentials = self.credentials(org_id, kind)
        try:
            identity = adapter.test(credentials)
        except ServiceError as error:
            self.record(org_id, kind, error.detail)
            raise
        self.record(org_id, kind, None)
        return ChannelTest(**identity)

    def webhook(self, channel_id: str, headers: Mapping[str, str], body: bytes) -> dict:
        """A request from a provider to a channel's own URL. The adapter verifies it against the raw body before
        anything is parsed, stored or queued."""
        found = self.channels.locate(channel_id)
        adapter = self.adapters.get(found[1]) if found else None
        if found is None or adapter is None or found[1] not in CONNECTED:
            raise ServiceError(404, "Channel not found.")
        org_id, kind = found
        result = adapter.receive(self.credentials(org_id, kind), headers, body)
        if result.challenge is not None:
            return {"challenge": result.challenge}
        if result.message is not None:
            self.receive(org_id, kind, result.message)
        return {}

    def is_enabled(self, org_id: str, kind: str) -> bool:
        return self.channels.get(org_id, kind)["enabled"]

    def receive(self, org_id: str, kind: str, message: Inbound) -> str | None:
        """Accepts one verified message from a push channel: filter, dedupe, queue. Nothing is stored and no model is
        called for a message the channel ignores. Returns the queued delivery's id, or None when it was ignored or
        this event id was already received."""
        try:
            channel = self.channels.get(org_id, kind)
        except ServiceError:
            return None
        text = message.text.strip()
        allowed = channel["config"].get("allowed_users", [])
        if (not channel["enabled"] or message.bot or message.sender not in allowed
                or not text or len(text) > MAX_QUESTION or self.resolve_release(org_id, kind) is None):
            return None
        try:
            self.sender_limit.hit(f"channel:{org_id}:{kind}", message.sender)
            self.channel_limit.hit(f"channel:{org_id}", kind)
        except ServiceError:
            return None
        delivery_id = self.deliveries.insert(org_id, kind, external_id=message.external_id,
                                             thread_key=message.thread_key, sender=message.sender, question=text)
        if delivery_id is not None:
            self.dispatch(org_id, delivery_id)
        return delivery_id

    def credentials(self, org_id: str, kind: str) -> dict:
        """The channel's decrypted credentials, for sending only. They never leave the delivery worker."""
        encrypted = self.channels.secret(org_id, kind)
        return json.loads(self.settings.providers.decrypt(encrypted)) if encrypted else {}

    def frame_ancestors(self, org_id: str) -> str:
        """The `frame-ancestors` value for the hosted page: this site, and the origins allowed to embed the widget."""
        try:
            origins = self.channels.get(org_id, "web")["config"]["allowed_origins"]
        except ServiceError:
            origins = []
        return " ".join(["'self'", *origins])

    def create_key(self, org_id: str, name: str) -> ApiKeyCreated:
        key = new_secret(KEY_PREFIX)
        item = self.keys.create(org_id, name, key[:SHOWN_CHARS], digest_of(key))
        return ApiKeyCreated(**item, key=key)

    def delete_key(self, org_id: str, key_id: str) -> None:
        self.keys.delete(org_id, key_id)

    def organization_of_key(self, key: str) -> str | None:
        return self.keys.organization_of(digest_of(key))
