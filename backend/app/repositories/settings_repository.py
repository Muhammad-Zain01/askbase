from app.core.errors import ServiceError
from app.core.providers import accepts_chat_model
from app.models.assistant import Assistant
from app.models.organization import OrganizationSettings, ProviderCredential
from app.repositories.base import OrgRepository, row, utc_now
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.provider_repository import ProviderRepository
from app.schemas.model_roles import EmbeddingProfile
from app.schemas.settings import INDEXING_FIELDS, IndexSettings


class SettingsRepository(OrgRepository):
    def get(self, org_id: str) -> dict:
        with self.read() as session:
            item = session.get(OrganizationSettings, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            return row(item)

    def update(self, org_id: str, changes: dict, encrypted_key: str | None = None,
               embedding_key: str | None = None, expected_updated_at: str | None = None) -> tuple[dict, str | None]:
        with self.write(org_id) as session:
            item = session.get(OrganizationSettings, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            if expected_updated_at is not None and item.updated_at != expected_updated_at:
                raise ServiceError(409, "Settings changed. Reload and review the saved values before trying again.")
            before = row(item)
            size = changes.get("chunk_size", item.chunk_size)
            if changes.get("chunk_overlap", item.chunk_overlap) >= size:
                raise ServiceError(422, "Chunk overlap must be smaller than chunk size.")
            provider = changes.get("provider", item.provider)
            if "provider" in changes and not encrypted_key and not session.get(ProviderCredential, (org_id, provider, "primary")):
                raise ServiceError(422, "Enter an API key for the selected provider.")
            if provider != item.provider:
                changes.setdefault("chat_model", None)
                assistant = session.get(Assistant, org_id)
                if assistant.chat_model and not accepts_chat_model(provider, assistant.chat_model):
                    raise ServiceError(422, "Clear or change the model override in Channels → Answer settings first.")
            model = changes.get("chat_model", item.chat_model)
            if model and not accepts_chat_model(provider, model):
                raise ServiceError(422, "Choose a chat model for the selected provider.")
            embedding_provider = changes.get("embedding_provider", item.embedding_provider)
            if embedding_provider != item.embedding_provider and "embedding_slot" not in changes:
                raise ServiceError(422, "Choose which credential to use for embeddings.")
            slot = changes.get("embedding_slot", item.embedding_slot)
            if embedding_key and slot != "embedding":
                raise ServiceError(422, "Choose a separate credential to change the embedding key.")
            if encrypted_key:
                ProviderRepository.store(session, org_id, provider, encrypted_key)
            if embedding_key:
                ProviderRepository.store(session, org_id, embedding_provider, embedding_key, slot)
            if not session.get(ProviderCredential, (org_id, embedding_provider, slot)):
                raise ServiceError(422, "Enter an API key for the selected embedding provider.")
            if "embedding_model" in changes or "embedding_provider" in changes:
                changes["embedding_profile"] = EmbeddingProfile.resolve(
                    embedding_provider, changes.get("embedding_model", item.embedding_model)).model_dump()
            for key, value in changes.items():
                setattr(item, key, value)
            item.updated_at = utc_now()
            reindex = any(before[field] != getattr(item, field) for field in INDEXING_FIELDS)
            if reindex and item.previous_index is None:
                item.previous_index = IndexSettings.model_validate(before).model_dump()
            job_id = IngestionJobRepository.queue_reindex(session, org_id) if reindex else None
            return row(item), job_id
