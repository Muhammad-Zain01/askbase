import logging
from collections.abc import Sequence

from redis import Redis
from redis.exceptions import RedisError

from app.core.errors import ServiceError
from app.core.visitor_updates import VisitorUpdates

logger = logging.getLogger(__name__)

LEASE_SECONDS = 90

# Keep the last revision for closed chats too, so slow heartbeats cannot reopen them.
SET_PRESENCE = """
local previous = redis.call('GET', KEYS[1])
local revision = tonumber(ARGV[1])
if previous then
    local separator = string.find(previous, ':')
    if tonumber(string.sub(previous, 1, separator - 1)) >= revision then
        return 0
    end
end
local was_open = previous and string.sub(previous, -2) == ':1' or false
redis.call('SET', KEYS[1], ARGV[1] .. ':' .. ARGV[2], 'EX', ARGV[3])
if was_open ~= (ARGV[2] == '1') then
    return 1
end
return 0
"""


class VisitorPresence:
    """Short-lived presence leases for the currently open visitor chat."""

    def __init__(self, redis_url: str, updates: VisitorUpdates):
        self.redis = Redis.from_url(redis_url, socket_timeout=2, decode_responses=True)
        self.set_presence = self.redis.register_script(SET_PRESENCE)
        self.updates = updates

    @staticmethod
    def key(org_id: str, conversation_id: str) -> str:
        return f"askbase:visitors:{org_id}:presence:{conversation_id}"

    def update(self, org_id: str, conversation_id: str, *, opened: bool, revision: int) -> None:
        try:
            changed = self.set_presence(keys=[self.key(org_id, conversation_id)],
                                        args=[revision, int(opened), LEASE_SECONDS])
        except RedisError as exc:
            raise ServiceError(503, "Visitor presence is unavailable.") from exc
        if changed:
            self.updates.publish(org_id)

    def active(self, org_id: str, conversation_ids: Sequence[str]) -> set[str]:
        if not conversation_ids:
            return set()
        try:
            leases = self.redis.mget([self.key(org_id, identifier) for identifier in conversation_ids])
        except RedisError:
            logger.warning("Could not read visitor presence")
            return set()
        return {identifier for identifier, lease in zip(conversation_ids, leases) if lease and lease.endswith(":1")}

    def close(self) -> None:
        self.redis.close()
