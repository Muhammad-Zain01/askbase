from app.core.errors import ServiceError
from app.core.providers import accepts_chat_model
from app.models.assistant import Assistant
from app.models.organization import OrganizationSettings
from app.repositories.base import OrgRepository, row, utc_now


class AssistantRepository(OrgRepository):
    def get(self, org_id: str) -> dict:
        with self.read() as session:
            item = session.get(Assistant, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            return row(item)

    def update(self, org_id: str, changes: dict) -> dict:
        with self.write(org_id) as session:
            item = session.get(Assistant, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            if model := changes.get("chat_model"):
                settings = session.get(OrganizationSettings, org_id)
                if not accepts_chat_model(settings.provider, model):
                    raise ServiceError(422, "Choose a model for this organization's provider.")
            for key, value in changes.items():
                setattr(item, key, value)
            item.updated_at = utc_now()
            return row(item)
