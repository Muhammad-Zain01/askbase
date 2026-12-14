from app.core.errors import ServiceError
from app.core.providers import accepts_chat_model
from app.models.assistant import Assistant
from app.models.organization import OrganizationSettings, ProviderCredential
from app.repositories.base import OrgRepository, row, utc_now
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.provider_repository import ProviderRepository
from app.schemas.settings import INDEXING_FIELDS


class SettingsRepository(OrgRepository):
    def get(self, org_id: str) -> dict:
        with self.read() as session:
            item = session.get(OrganizationSettings, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            return row(item)

    def update(self, org_id: str, changes: dict, encrypted_key: str | None = None) -> tuple[dict, str | None]:
        with self.write(org_id) as session:
            item = session.get(OrganizationSettings, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            before = row(item)
            size = changes.get("chunk_size", item.chunk_size)
            if changes.get("chunk_overlap", item.chunk_overlap) >= size:
                raise ServiceError(422, "Chunk overlap must be smaller than chunk size.")
            provider = changes.get("provider", item.provider)
            if "provider" in changes and not encrypted_key and not session.get(ProviderCredential, (org_id, provider)):
                raise ServiceError(422, "Enter an API key for the selected provider.")
            if provider != item.provider:
                changes.setdefault("chat_model", None)
                assistant = session.get(Assistant, org_id)
                if assistant.chat_model and not accepts_chat_model(provider, assistant.chat_model):
                    assistant.chat_model = None
                    assistant.updated_at = utc_now()
            model = changes.get("chat_model", item.chat_model)
            if model and not accepts_chat_model(provider, model):
                raise ServiceError(422, "Choose a chat model for the selected provider.")
            if encrypted_key:
                ProviderRepository.store(session, org_id, provider, encrypted_key)
            for key, value in changes.items():
                setattr(item, key, value)
            item.updated_at = utc_now()
            updated = row(item)
            reindex = any(before[field] != updated[field] for field in INDEXING_FIELDS)
            job_id = IngestionJobRepository.queue_reindex(session, org_id) if reindex else None
            return updated, job_id
