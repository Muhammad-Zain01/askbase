from app.services.conversation_service import ConversationService


class SessionController:
    def __init__(self, service: ConversationService):
        self.service = service

    def create(self, body):
        return self.service.create(body.title)

    def list(self, limit, offset):
        return self.service.list(limit, offset)

    def get(self, session_id):
        return self.service.get(session_id)

    def update(self, session_id, body):
        return self.service.rename(session_id, body.title)

    def delete(self, session_id):
        self.service.delete(session_id)
