from app.services.assistant_service import AssistantService


class AssistantController:
    def __init__(self, service: AssistantService):
        self.service = service

    def get(self, org_id):
        return self.service.get(org_id)

    def update(self, org_id, body):
        return self.service.update(org_id, body)

    def frame_ancestors(self, org_id):
        return self.service.frame_ancestors(org_id)

    def list_keys(self, org_id):
        return self.service.list_keys(org_id)

    def create_key(self, org_id, body):
        return self.service.create_key(org_id, body.name)

    def delete_key(self, org_id, key_id):
        self.service.delete_key(org_id, key_id)
