from redis import Redis
from redis.exceptions import RedisError

from app.core.errors import ServiceError


class RateLimiter:
    """A fixed-window counter in Redis, shared by every API process. Visitor endpoints spend model calls, so they
    are limited per caller: a hit past the limit is refused until the window ends."""

    def __init__(self, redis_url: str, limit: int, window_seconds: int = 60,
                 message: str = "Too many questions. Wait a minute and try again."):
        self.redis = Redis.from_url(redis_url, socket_timeout=2)
        self.limit = limit
        self.window = window_seconds
        self.message = message

    def hit(self, scope: str, caller: str, limit: int | None = None) -> None:
        """`limit` replaces the usual one for a caller with a limit of its own."""
        key = f"askbase:rate:{scope}:{caller}"
        try:
            with self.redis.pipeline() as pipe:
                pipe.incr(key)
                pipe.expire(key, self.window, nx=True)
                count = pipe.execute()[0]
        except RedisError as exc:
            raise ServiceError(503, "Rate limiting is unavailable. Try again shortly.") from exc
        if count > (self.limit if limit is None else limit):
            raise ServiceError(429, self.message)

    def used(self, scope: str, caller: str) -> int:
        """How many hits the present window already has."""
        try:
            return int(self.redis.get(f"askbase:rate:{scope}:{caller}") or 0)
        except RedisError as exc:
            raise ServiceError(503, "Rate limiting is unavailable. Try again shortly.") from exc

    def close(self) -> None:
        self.redis.close()
