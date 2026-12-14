from app.agent_events.stream import stream_turn
from app.services.conversation_service import ConversationService


class ConversationController:
    def __init__(self, service: ConversationService):
        self.service = service

    def chat(self, org_id, user_id, body):
        return stream_turn(self.service.prepare(org_id, user_id, body), public=False,
                           visible=self.service.rag.tools.repository.policy(org_id)["workspace_activity"])

    def messages(self, org_id, session_id, limit, offset):
        return self.service.messages(org_id, session_id, limit, offset)
