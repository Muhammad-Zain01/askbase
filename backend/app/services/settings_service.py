from app.core.config import EMBEDDING_MODELS, Settings
from app.core.errors import ServiceError
from app.core.process_lock import OrgLocks
from app.core.providers import PROVIDERS, accepts_chat_model
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.provider_repository import ProviderRepository
from app.repositories.settings_repository import SettingsRepository
from app.schemas.settings import OrganizationSetup, PipelineSettings, SettingsResponse, SettingsUpdate


class SettingsService:
    """Organization settings and provider credentials used by the API and worker."""

    def __init__(self, repository: SettingsRepository, assistants: AssistantRepository, defaults: Settings, providers: ProviderRepository):
        self.repository = repository
        self.assistants = assistants
        self.providers = providers
        self.publication_lock = OrgLocks(defaults.data_dir / 'locks', 'publication-settings')

    def prepare_setup(self, setup: OrganizationSetup) -> tuple[dict, str]:
        values = setup.model_dump(exclude={"api_key"})
        return values, self.providers.encrypt(setup.api_key.get_secret_value())

    def response(self, org_id: str, values: dict) -> SettingsResponse:
        provider = PROVIDERS[values["provider"]]
        default = provider.default_model
        return SettingsResponse(**values, default_chat_model=default, chat_models=list(provider.chat_models),
                                effective_chat_model=values["chat_model"] or default,
                                configured_providers=self.providers.configured(org_id),
                                embedding_models=list(EMBEDDING_MODELS))

    def get(self, org_id: str) -> SettingsResponse:
        return self.response(org_id, self.repository.get(org_id))

    def update(self, org_id: str, body: SettingsUpdate) -> tuple[SettingsResponse, str | None]:
        changes = body.model_dump(exclude_unset=True, exclude={"api_key"})
        encrypted_key = self.providers.encrypt(body.api_key.get_secret_value()) if body.api_key else None
        with self.publication_lock(org_id):
            saved, job_id = self.repository.update(org_id, changes, encrypted_key)
        return self.response(org_id, saved), job_id

    def draft_pipeline(self, org_id: str) -> PipelineSettings:
        values = self.repository.get(org_id)
        assistant = self.assistants.get(org_id)
        provider = values["provider"]
        chat_model = assistant["chat_model"] or values["chat_model"] or PROVIDERS[provider].default_model
        if not accepts_chat_model(provider, chat_model):
            raise ServiceError(422, "Choose an assistant model supported by this organization's provider.")
        return PipelineSettings(provider=provider, chat_model=chat_model, embedding_model=values["embedding_model"],
                                chunk_size=values["chunk_size"], chunk_overlap=values["chunk_overlap"],
                                search_mode=values["search_mode"], top_k=assistant["top_k"], instructions=assistant["instructions"])
