from app.services.assistant_service import AssistantService


class AssistantController:
    def __init__(self, service: AssistantService):
        self.service = service

    def get(self, org_id):
        return self.service.get(org_id)

    def update(self, org_id, body):
        return self.service.update(org_id, body)
