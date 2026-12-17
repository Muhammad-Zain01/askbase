from app.agent_events.stream import ChatPool, stream_turn
from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.security import digest_of
from app.services.channel_service import ChannelService
from app.services.visitor_service import VisitorService


class VisitorController:
    def __init__(self, service: VisitorService, channels: ChannelService, limiter: RateLimiter, pool: ChatPool):
        self.pool = pool
        self.service = service
        self.channels = channels
        self.limiter = limiter

    def about(self, org_id):
        return self.service.about(org_id)

    def answer(self, org_id, body, caller):
        self.service.open(org_id, "web")  # A channel that is off answers 404 and costs nothing.
        self.limiter.hit(f"visitor:{org_id}", caller)
        return stream_turn(lambda events: self.service.answer(org_id, body, events), public=True,
                           pool=self.pool, visible=self.service.rag.tools.activity_visible(org_id, public=True))

    def set_presence(self, org_id, exchange_id, body):
        self.service.set_presence(org_id, exchange_id, body)

    def rate(self, org_id, exchange_id, body, caller):
        self.service.open(org_id, "web")
        self.limiter.hit(f"feedback:{org_id}", caller)
        self.service.rate(org_id, exchange_id, body.value, "web")

    def organization_of_key(self, key):
        org_id = self.channels.organization_of_key(key)
        if org_id is None:
            raise ServiceError(401, "The API key is not valid.")
        return org_id

    def answer_for_key(self, key, body):
        org_id = self.organization_of_key(key)
        self.service.open(org_id, "api")
        self.limiter.hit("key", digest_of(key))
        return self.service.answer(org_id, body)

    def rate_for_key(self, key, exchange_id, body):
        org_id = self.organization_of_key(key)
        self.service.open(org_id, "api")
        self.limiter.hit("key", digest_of(key))
        self.service.rate(org_id, exchange_id, body.value, "api")
