from app.services.conversation_service import ConversationService


class SessionController:
    def __init__(self, service: ConversationService):
        self.service = service

    def create(self, org_id, body):
        return self.service.create(org_id, body.title)

    def list(self, org_id, limit, offset):
        return self.service.list(org_id, limit, offset)

    def get(self, org_id, session_id):
        return self.service.get(org_id, session_id)

    def update(self, org_id, session_id, body):
        return self.service.rename(org_id, session_id, body.title)

    def delete(self, org_id, session_id):
        self.service.delete(org_id, session_id)
