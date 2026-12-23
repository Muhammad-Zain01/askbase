from app.agent_events.stream import ChatPool, stream_turn
from app.core.rate_limit import RateLimiter
from app.services.channel_service import ChannelService
from app.services.key_service import KeyAccess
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

    def answer(self, org_id, channel_id, body, caller):
        self.service.open(org_id, channel_id)  # A channel that is off answers 404 and costs nothing.
        self.limiter.hit(f"visitor:{channel_id}", caller)
        return stream_turn(lambda events: self.service.answer(org_id, channel_id, body, events), public=True,
                           pool=self.pool, visible=self.service.agent.tools.activity_visible(org_id, public=True))

    def set_presence(self, org_id, channel_id, exchange_id, body):
        self.service.set_presence(org_id, channel_id, exchange_id, body)

    def rate(self, org_id, channel_id, exchange_id, body, caller):
        self.service.open(org_id, channel_id)
        self.limiter.hit(f"feedback:{channel_id}", caller)
        self.service.rate(org_id, channel_id, exchange_id, body.value)

    def answer_for_key(self, access: KeyAccess, body):
        self.service.open(access.org_id, access.channel_id)
        self.limiter.hit("key", access.key_id)
        return self.service.answer(access.org_id, access.channel_id, body, key_id=access.key_id)

    def rate_for_key(self, access: KeyAccess, exchange_id, body):
        self.service.open(access.org_id, access.channel_id)
        self.limiter.hit("key", access.key_id)
        self.service.rate(access.org_id, access.channel_id, exchange_id, body.value)
