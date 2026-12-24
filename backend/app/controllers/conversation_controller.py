from app.agent_events.stream import ChatPool, stream_turn
from app.services.conversation_service import ConversationService


class ConversationController:
    def __init__(self, service: ConversationService, pool: ChatPool):
        self.pool = pool
        self.service = service

    def chat(self, org_id, user_id, body):
        return stream_turn(self.service.prepare(org_id, user_id, body, can_confirm=True), public=False,
                           pool=self.pool, visible=self.service.agent.tools.activity_visible(org_id, public=False))

    def confirm(self, org_id, user_id, message_id, action):
        return self.service.confirm(org_id, user_id, message_id, action)

    def messages(self, org_id, session_id, limit, offset):
        return self.service.messages(org_id, session_id, limit, offset)
