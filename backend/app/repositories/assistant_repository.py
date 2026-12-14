from sqlalchemy import select

from app.core.errors import ServiceError
from app.core.ids import new_id
from app.core.providers import accepts_chat_model
from app.models.assistant import ApiKey, Assistant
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


class ApiKeyRepository(OrgRepository):
    DIGEST_FIELDS = ("digest",)

    def list(self, org_id: str) -> list[dict]:
        with self.read() as session:
            return [row(item, exclude=self.DIGEST_FIELDS) for item in session.scalars(
                select(ApiKey).where(ApiKey.org_id == org_id).order_by(ApiKey.created_at.desc(), ApiKey.id))]

    def create(self, org_id: str, name: str, prefix: str, digest: str) -> dict:
        with self.write() as session:
            item = ApiKey(id=new_id(), org_id=org_id, name=name, prefix=prefix, digest=digest, created_at=utc_now())
            session.add(item)
            session.flush()
            return row(item, exclude=self.DIGEST_FIELDS)

    def delete(self, org_id: str, key_id: str) -> None:
        with self.write() as session:
            item = self.require(session, ApiKey, org_id, key_id, "API key not found.")
            session.delete(item)

    def organization_of(self, digest: str) -> str | None:
        """The organization a key belongs to. This is how a request that carries only a key gets its organization,
        so it is the one lookup that does not start from one."""
        with self.read() as session:
            return session.scalar(select(ApiKey.org_id).where(ApiKey.digest == digest))
