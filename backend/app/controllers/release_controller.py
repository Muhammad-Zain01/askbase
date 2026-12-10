from app.services.release_service import ReleaseService


class ReleaseController:
    def __init__(self, service: ReleaseService):
        self.service = service

    def list(self, org_id):
        return self.service.list(org_id)

    def publish(self, org_id):
        return self.service.publish(org_id)

    def make_live(self, org_id, number):
        return self.service.make_live(org_id, number)
