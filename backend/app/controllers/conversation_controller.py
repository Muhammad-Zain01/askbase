from app.services.conversation_service import ConversationService


class ConversationController:
    def __init__(self, service: ConversationService):
        self.service = service

    def chat(self, body):
        return self.service.chat(body)

    def messages(self, session_id, limit, offset):
        return self.service.messages(session_id, limit, offset)
