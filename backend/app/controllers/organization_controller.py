from app.services.organization_service import OrganizationService


class OrganizationController:
    def __init__(self, service: OrganizationService):
        self.service = service

    def list(self, user):
        return self.service.list(user["id"])

    def get(self, access):
        return self.service.get(access)

    def create(self, user, body):
        return self.service.create(user["id"], body)

    def rename(self, access, body):
        return self.service.rename(access, body.name)
