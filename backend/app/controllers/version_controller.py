from app.core.target import Target
from app.schemas.version import CreateVersion, VersionUpdate
from app.services.version_service import VersionService


class VersionController:
    def __init__(self, service: VersionService):
        self.service = service

    def list(self, org_id):
        return self.service.list(org_id)

    def create(self, org_id, body: CreateVersion):
        source = Target.draft() if body.from_version is None else Target.of_version(body.from_version)
        return self.service.create(org_id, body.name, source, body.note, body.settings, body.tools)

    def update(self, org_id, number, body: VersionUpdate):
        return self.service.rename(org_id, number, body.changes())

    def delete(self, org_id, number):
        self.service.delete(org_id, number)
