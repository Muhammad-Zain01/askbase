import logging
from collections.abc import AsyncIterator, Callable
from time import monotonic

from redis import Redis
from redis.asyncio import Redis as AsyncRedis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)


class VisitorUpdates:
    """Deliver organization-scoped refresh signals across API processes."""

    def __init__(self, redis_url: str):
        self.publisher = Redis.from_url(redis_url, socket_timeout=2)
        self.subscriber = AsyncRedis.from_url(redis_url, socket_connect_timeout=2)

    @staticmethod
    def channel(org_id: str) -> str:
        return f"askbase:visitors:{org_id}:updates"

    def publish(self, org_id: str) -> None:
        try:
            self.publisher.publish(self.channel(org_id), "changed")
        except RedisError:
            # History remains readable when the notification service is unavailable.
            logger.warning("Could not publish a visitor history update")

    async def stream(self, org_id: str, authorize: Callable[[], None]) -> AsyncIterator[str]:
        from starlette.concurrency import run_in_threadpool

        channel = self.channel(org_id)
        try:
            async with self.subscriber.pubsub() as subscription:
                await subscription.subscribe(channel)
                # Wait for Redis to acknowledge the subscription before refreshing the initial snapshot.
                subscribed = await subscription.get_message(timeout=2)
                if not subscribed or subscribed["type"] != "subscribe":
                    return
                yield "data: changed\n\n"

                # Periodic reconnects revalidate sessions and bound shutdown time.
                deadline = monotonic() + 60
                while (remaining := deadline - monotonic()) > 0:
                    message = await subscription.get_message(ignore_subscribe_messages=True, timeout=min(10, remaining))
                    await run_in_threadpool(authorize)
                    yield "data: changed\n\n" if message else ": keepalive\n\n"
        except RedisError:
            logger.warning("Visitor history update stream disconnected")

    async def close(self) -> None:
        try:
            self.publisher.close()
        finally:
            await self.subscriber.aclose()
