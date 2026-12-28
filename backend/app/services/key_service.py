import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy.exc import SQLAlchemyError

from app.core.errors import ServiceError
from app.core.security import digest_of, new_secret
from app.repositories.base import utc_now
from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository
from app.repositories.key_action_repository import KeyActionRepository
from app.schemas.channels import KEYED, ApiKeyCreated, ApiKeyResponse, ChannelKind
from app.schemas.keys import PERMISSIONS, AgentAccess, ChannelAccess, KeyActionEntry, KeyEntry, Permission, WorkspaceKeyInput

logger = logging.getLogger(__name__)

KEY_PREFIX = "ab_"
# A person can tell a key for an agent from a channel key by its first characters.
WORKSPACE_PREFIX = "abw_"
SHOWN_CHARS = 10
# The newest changes of one key that its page shows.
SHOWN_ACTIONS = 200


@dataclass(frozen=True)
class KeyAccess:
    """What a valid key may reach: one channel of one organization, and nothing else."""

    org_id: str
    key_id: str
    channel_id: str
    channel_kind: ChannelKind


@dataclass(frozen=True)
class WorkspaceAccess:
    """What a valid workspace key may do: these permissions in one organization, for the person who made it."""

    org_id: str
    key_id: str
    user_id: str
    permissions: frozenset[Permission]


def known(permissions: Sequence[str]) -> list[Permission]:
    """The stored names this release knows. Any other grants nothing."""
    return [name for name in PERMISSIONS if name in permissions]


class KeyService:
    """API keys: the only code that creates one or turns one into access. A channel key belongs to one channel and a
    workspace key to an agent. Each has its own lookup, so neither can open the other's door."""

    def __init__(self, keys: ApiKeyRepository, channels: ChannelRepository, actions: KeyActionRepository):
        self.keys = keys
        self.channels = channels
        self.actions = actions

    def authenticate(self, key: str) -> KeyAccess:
        found = self.keys.find(digest_of(key))
        if found is None:
            raise ServiceError(401, "The API key is not valid.")
        self.note_use(found)
        return KeyAccess(found["org_id"], found["id"], found["channel_id"], found["channel_kind"])

    def authenticate_workspace(self, key: str) -> WorkspaceAccess:
        found = self.keys.find_workspace(digest_of(key))
        if found is None:
            raise ServiceError(401, "This workspace key does not work. It may have expired or been revoked.")
        self.note_use(found)
        return WorkspaceAccess(found["org_id"], found["id"], found["created_by"], frozenset(known(found["permissions"])))

    def note_use(self, found: dict) -> None:
        try:
            self.keys.touch(found["org_id"], found["id"], found["last_used_at"])
        except SQLAlchemyError as error:
            # Knowing when a key was used is not worth refusing the request that uses it.
            logger.warning("Could not record the use of an API key: %s", type(error).__name__)

    def list(self, org_id: str) -> Sequence[KeyEntry]:
        """Every key of the organization, those that were revoked last."""
        now = utc_now()
        return [KeyEntry(**key, access=self.access(key, now)) for key in self.keys.list(org_id)]

    @staticmethod
    def access(key: dict, now: str) -> ChannelAccess | AgentAccess:
        if key["kind"] == "channel":
            return ChannelAccess(channel_id=key["channel_id"], channel_name=key["channel_name"], channel_kind=key["channel_kind"])
        status = "expired" if key["expires_at"] and key["expires_at"] <= now else "active" if key["creator_allowed"] else "stopped"
        return AgentAccess(permissions=known(key["permissions"]), expires_at=key["expires_at"], status=status)

    def changes(self, org_id: str, key_id: str) -> Sequence[KeyActionEntry]:
        """What a workspace key changed, newest first. A revoked key keeps its record."""
        self.keys.require_workspace(org_id, key_id)
        return [KeyActionEntry(**item) for item in self.actions.list(org_id, key_id, SHOWN_ACTIONS)]

    def create(self, org_id: str, actor_id: str, channel_id: str, name: str) -> ApiKeyCreated:
        if self.channels.get(org_id, channel_id)["kind"] not in KEYED:
            raise ServiceError(404, "Channel not found.")
        return self.issue(org_id, actor_id, name, KEY_PREFIX, channel_id=channel_id)

    def create_workspace(self, org_id: str, actor_id: str, body: WorkspaceKeyInput) -> ApiKeyCreated:
        """The caller has checked that the actor owns the organization."""
        days = body.expires_in_days
        expires = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat() if days else None
        return self.issue(org_id, actor_id, body.name, WORKSPACE_PREFIX, kind="workspace",
                          permissions=body.permissions, expires_at=expires)

    def issue(self, org_id: str, actor_id: str, name: str, prefix: str, **access) -> ApiKeyCreated:
        key = new_secret(prefix)
        item = self.keys.create(org_id, actor_id, name, key[:SHOWN_CHARS], digest_of(key), **access)
        return ApiKeyCreated(**ApiKeyResponse(**item).model_dump(), key=key)

    def revoke(self, org_id: str, actor_id: str, key_id: str, channel_id: str | None = None) -> None:
        """A key of this channel, or without one a workspace key."""
        self.keys.revoke(org_id, actor_id, channel_id, key_id)
