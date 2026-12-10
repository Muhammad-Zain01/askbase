from app.services.conversation_service import ConversationService


class ConversationController:
    def __init__(self, service: ConversationService):
        self.service = service

    def chat(self, org_id, body):
        return self.service.chat(org_id, body)

    def messages(self, org_id, session_id, limit, offset):
        return self.service.messages(org_id, session_id, limit, offset)
