from app.agent_events.stream import ChatPool, stream_turn
from app.services.conversation_service import ConversationService


class ConversationController:
    def __init__(self, service: ConversationService, pool: ChatPool):
        self.pool = pool
        self.service = service

    def chat(self, org_id, user_id, body, proof=None):
        return stream_turn(self.service.prepare(org_id, user_id, body), public=False,
                           pool=self.pool, proof=proof, visible=self.service.rag.tools.activity_visible(org_id, public=False))

    def messages(self, org_id, session_id, limit, offset):
        return self.service.messages(org_id, session_id, limit, offset)
