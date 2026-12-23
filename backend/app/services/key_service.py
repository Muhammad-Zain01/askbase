import logging
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy.exc import SQLAlchemyError

from app.core.errors import ServiceError
from app.core.security import digest_of, new_secret
from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository
from app.schemas.channels import KEYED, ApiKeyCreated, ApiKeyResponse, ChannelKind
from app.schemas.keys import ChannelAccess, KeyEntry

logger = logging.getLogger(__name__)

KEY_PREFIX = "ab_"
SHOWN_CHARS = 10


@dataclass(frozen=True)
class KeyAccess:
    """What a valid key may reach: one channel of one organization, and nothing else."""

    org_id: str
    key_id: str
    channel_id: str
    channel_kind: ChannelKind


class KeyService:
    """API keys: the only code that creates one or turns one into access. A key belongs to one channel."""

    def __init__(self, keys: ApiKeyRepository, channels: ChannelRepository):
        self.keys = keys
        self.channels = channels

    def authenticate(self, key: str) -> KeyAccess:
        found = self.keys.find(digest_of(key))
        if found is None:
            raise ServiceError(401, "The API key is not valid.")
        try:
            self.keys.touch(found["org_id"], found["id"], found["last_used_at"])
        except SQLAlchemyError as error:
            # Knowing when a key was used is not worth refusing the request that uses it.
            logger.warning("Could not record the use of an API key: %s", type(error).__name__)
        return KeyAccess(found["org_id"], found["id"], found["channel_id"], found["channel_kind"])

    def list(self, org_id: str) -> Sequence[KeyEntry]:
        """Every key of the organization, the working ones first and then those that were revoked."""
        return [KeyEntry(**key, access=ChannelAccess(channel_id=key["channel_id"], channel_name=key["channel_name"],
                                                     channel_kind=key["channel_kind"]))
                for key in self.keys.list(org_id)]

    def create(self, org_id: str, actor_id: str, channel_id: str, name: str) -> ApiKeyCreated:
        if self.channels.get(org_id, channel_id)["kind"] not in KEYED:
            raise ServiceError(404, "Channel not found.")
        key = new_secret(KEY_PREFIX)
        item = self.keys.create(org_id, actor_id, channel_id, name, key[:SHOWN_CHARS], digest_of(key))
        return ApiKeyCreated(**ApiKeyResponse(**item).model_dump(), key=key)

    def revoke(self, org_id: str, actor_id: str, channel_id: str, key_id: str) -> None:
        self.keys.revoke(org_id, actor_id, channel_id, key_id)
