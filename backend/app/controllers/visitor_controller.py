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

    def browser_org(self, channel_id, kind):
        return self.channels.browser_org(channel_id, kind)

    def about(self, org_id, channel_id):
        return self.service.about(org_id, channel_id)

    def answer(self, org_id, channel_id, body, caller, proof=None):
        self.service.open(org_id, channel_id)  # A channel that is off answers 404 and costs nothing.
        self.limiter.hit(f"visitor:{channel_id}", caller)
        return stream_turn(lambda events: self.service.answer(org_id, channel_id, body, events), public=True,
                           pool=self.pool, proof=proof, visible=self.service.rag.tools.activity_visible(org_id, public=True))

    def set_presence(self, org_id, channel_id, exchange_id, body):
        self.service.set_presence(org_id, channel_id, exchange_id, body)

    def rate(self, org_id, channel_id, exchange_id, body, caller):
        self.service.open(org_id, channel_id)
        self.limiter.hit(f"feedback:{channel_id}", caller)
        self.service.rate(org_id, channel_id, exchange_id, body.value)

    def channel_of_key(self, key):
        found = self.channels.channel_of_key(key)
        if found is None:
            raise ServiceError(401, "The API key is not valid.")
        return found

    def answer_for_key(self, key, body):
        org_id, channel_id = self.channel_of_key(key)
        self.service.open(org_id, channel_id)
        self.limiter.hit("key", digest_of(key))
        return self.service.answer(org_id, channel_id, body)

    def rate_for_key(self, key, exchange_id, body):
        org_id, channel_id = self.channel_of_key(key)
        self.service.open(org_id, channel_id)
        self.limiter.hit("key", digest_of(key))
        self.service.rate(org_id, channel_id, exchange_id, body.value)
