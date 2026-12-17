import httpx
from pydantic import SecretStr

from app.core.config import EMBEDDING_MODELS, Settings
from app.core.errors import ServiceError
from app.core.process_lock import OrgLocks
from app.core.providers import PROVIDERS, ProviderId, accepts_chat_model
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.provider_repository import ProviderRepository
from app.repositories.settings_repository import SettingsRepository
from app.schemas.model_roles import EmbeddingProfile
from app.schemas.settings import OrganizationSetup, PipelineSettings, ProviderTest, SettingsResponse, SettingsUpdate


class SettingsService:
    """Organization settings and provider credentials used by the API and worker."""

    def __init__(self, repository: SettingsRepository, assistants: AssistantRepository, defaults: Settings, providers: ProviderRepository):
        self.repository = repository
        self.assistants = assistants
        self.providers = providers
        self.publication_lock = OrgLocks(defaults.data_dir / 'locks', 'publication-settings')

    @staticmethod
    def check_key(provider: ProviderId, key: str) -> None:
        # Only check authentication. No prompts, documents, model inference or redirect following.
        url = PROVIDERS[provider].url + ("/key" if provider == "openrouter" else "/models")
        try:
            with httpx.Client(timeout=5, trust_env=False) as client:
                with client.stream("GET", url, headers=PROVIDERS[provider].headers(key)) as response:
                    if response.status_code in (401, 403):
                        raise ServiceError(422, "The provider declined this key. Check the key and its permissions.")
                    if response.status_code != 200:
                        raise ServiceError(503, "The provider could not verify this key. Try again later.")
        except httpx.HTTPError as exc:
            raise ServiceError(503, "The provider is unavailable. Check the connection and try again.") from exc

    def test(self, body: ProviderTest, org_id: str | None = None) -> None:
        if body.api_key:
            key = body.api_key.get_secret_value()
        elif org_id:
            key = self.providers.require(org_id, body.provider, body.slot)
        else:
            raise ServiceError(422, "Enter an API key first.")
        self.check_key(body.provider, key)

    def checked_key(self, provider: ProviderId, value: SecretStr) -> str:
        key = value.get_secret_value()
        self.check_key(provider, key)
        return self.providers.encrypt(key)

    def prepare_setup(self, setup: OrganizationSetup) -> tuple[dict, str, str | None]:
        values = setup.model_dump(exclude={"api_key", "embedding_api_key"})
        primary = self.checked_key(setup.provider, setup.api_key)
        separate = self.checked_key(values["embedding_provider"], setup.embedding_api_key) if setup.embedding_api_key else None
        return values, primary, separate

    def response(self, org_id: str, values: dict) -> SettingsResponse:
        provider = PROVIDERS[values["provider"]]
        default = provider.default_model
        return SettingsResponse(**values, default_chat_model=default, chat_models=list(provider.chat_models),
                                effective_chat_model=values["chat_model"] or default,
                                credentials=self.providers.roles(org_id, values),
                                embedding_models=list(EMBEDDING_MODELS))

    def get(self, org_id: str) -> SettingsResponse:
        return self.response(org_id, self.repository.get(org_id))

    def update(self, org_id: str, body: SettingsUpdate) -> tuple[SettingsResponse, str | None]:
        changes = body.model_dump(exclude_unset=True, exclude={"api_key", "embedding_api_key", "expected_updated_at"})
        before = self.repository.get(org_id)
        expected = body.expected_updated_at or before["updated_at"]
        if expected != before["updated_at"]:
            raise ServiceError(409, "Settings changed. Reload and review the saved values before trying again.")
        answer = body.provider or before["provider"]
        embedding = body.embedding_provider or before["embedding_provider"]
        if body.embedding_api_key and (body.embedding_slot or before["embedding_slot"]) != "embedding":
            raise ServiceError(422, "Choose a separate embedding credential first.")
        encrypted_key = self.checked_key(answer, body.api_key) if body.api_key else None
        embedding_key = self.checked_key(embedding, body.embedding_api_key) if body.embedding_api_key else None
        with self.publication_lock(org_id):
            saved, job_id = self.repository.update(org_id, changes, encrypted_key, embedding_key,
                                                   expected)
        return self.response(org_id, saved), job_id

    def draft_pipeline(self, org_id: str) -> PipelineSettings:
        values = self.repository.get(org_id)
        assistant = self.assistants.get(org_id)
        provider = values["provider"]
        chat_model = assistant["chat_model"] or values["chat_model"] or PROVIDERS[provider].default_model
        if not accepts_chat_model(provider, chat_model):
            raise ServiceError(422, "Choose an assistant model supported by this organization's provider.")
        profile = EmbeddingProfile.model_validate(values["embedding_profile"])
        if profile.provider != values["embedding_provider"] or profile.model != values["embedding_model"]:
            raise ServiceError(409, "Rebuild Draft with the saved embedding settings.")
        return PipelineSettings(embedding_profile=profile, embedding_slot=values["embedding_slot"],
                                provider=provider, chat_model=chat_model, embedding_model=values["embedding_model"],
                                chunk_size=values["chunk_size"], chunk_overlap=values["chunk_overlap"],
                                top_k=assistant["top_k"], instructions=assistant["instructions"])
