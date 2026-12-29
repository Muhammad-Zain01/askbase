from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

from app.core.errors import ServiceError
from app.core.config import EMBEDDING_MODELS
from app.schemas.model_roles import EmbeddingProfile, IndexProfile
from app.core.providers import PROVIDERS, ModelRole, CredentialSlot, ProviderId, accepts_chat_model, provider_model


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: ProviderId | None = None
    expected_updated_at: str | None = Field(default=None, min_length=1, max_length=50)
    embedding_provider: ProviderId | None = None
    embedding_slot: CredentialSlot | None = None
    embedding_api_key: SecretStr | None = Field(default=None, min_length=1, max_length=1024)
    api_key: SecretStr | None = Field(default=None, min_length=1, max_length=1024)
    chat_model: str | None = Field(default=None, max_length=200)
    embedding_model: str | None = None
    chunk_size: int | None = Field(default=None, ge=200, le=8000, strict=True)
    chunk_overlap: int | None = Field(default=None, ge=0, le=7999, strict=True)

    @field_validator("chat_model")
    @classmethod
    def clean_model(cls, value: str | None) -> str | None:
        value = value.strip() if value else None
        return provider_model(value) if value else None

    @field_validator("api_key", "embedding_api_key")
    @classmethod
    def valid_api_key(cls, value: SecretStr | None) -> SecretStr:
        if value is None:
            raise ValueError("Keys used for answers, indexing or saved versions cannot be removed. Supply a replacement.")
        if not all(33 <= ord(char) <= 126 for char in value.get_secret_value()):
            raise ValueError("Enter a valid provider API key.")
        return value

    @field_validator("provider", "embedding_provider", "embedding_slot", "embedding_model",
                     "chunk_size", "chunk_overlap", "expected_updated_at")
    @classmethod
    def not_null(cls, value):
        if value is None:
            raise ValueError("This setting cannot be null.")
        return value

    @field_validator("embedding_provider")
    @classmethod
    def embedding_supported(cls, value: ProviderId) -> ProviderId:
        if "embedding" not in PROVIDERS[value].roles:
            raise ValueError("Choose an embedding provider.")
        return value

    @field_validator("embedding_model")
    @classmethod
    def known_embedding_model(cls, value: str) -> str:
        if value not in EMBEDDING_MODELS:
            raise ValueError("Choose one of the supported embedding models.")
        return value


class ProviderTest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["chat", "embedding"]
    provider: ProviderId
    slot: CredentialSlot
    api_key: SecretStr | None = Field(default=None, min_length=1, max_length=1024)

    @model_validator(mode="after")
    def validate_key(self):
        if self.role not in PROVIDERS[self.provider].roles:
            raise ValueError("Choose a provider that supports this role.")
        if self.role == "chat" and self.slot != "primary":
            raise ValueError("Choose the primary credential for chat.")
        if self.api_key is not None:
            SettingsUpdate.valid_api_key(self.api_key)
        return self


class OrganizationSetup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: ProviderId
    embedding_provider: ProviderId | None = None
    embedding_slot: CredentialSlot = "primary"
    embedding_api_key: SecretStr | None = Field(default=None, min_length=1, max_length=1024)
    api_key: SecretStr = Field(min_length=1, max_length=1024)
    chat_model: str = Field(max_length=200)
    embedding_model: str = "openai/text-embedding-3-small"
    chunk_size: int = Field(default=1000, ge=200, le=8000, strict=True)
    chunk_overlap: int = Field(default=150, ge=0, le=7999, strict=True)

    @model_validator(mode="after")
    def validate_setup(self):
        SettingsUpdate(**self.model_dump(exclude_unset=True))
        self.embedding_provider = self.embedding_provider or self.provider
        SettingsUpdate.embedding_supported(self.embedding_provider)
        if "evaluation" not in PROVIDERS[self.provider].roles:
            if self.embedding_slot != "primary" or not self.embedding_api_key:
                raise ValueError("Set a separate provider key for embeddings and evaluations.")
        elif self.embedding_slot == "primary" and self.embedding_provider != self.provider:
            raise ValueError("Choose a separate key for a different embedding provider.")
        elif (self.embedding_slot == "embedding") != (self.embedding_api_key is not None):
            raise ValueError("Provide a key only when using a separate embedding credential.")
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("Chunk overlap must be smaller than chunk size.")
        if not accepts_chat_model(self.provider, self.chat_model):
            raise ValueError("Choose a chat model for the selected provider.")
        self.chat_model = provider_model(self.chat_model)
        return self


class ProviderOption(BaseModel):
    id: ProviderId
    name: str
    chat_models: tuple[str, ...]
    roles: tuple[ModelRole, ...]


class SetupOptions(BaseModel):
    providers: list[ProviderOption]
    embedding_models: list[str]
    chunk_size: int
    chunk_overlap: int


def setup_options(chunk_size: int, chunk_overlap: int) -> SetupOptions:
    return SetupOptions(
        providers=[ProviderOption(id=key, name=provider.name, roles=provider.roles, chat_models=provider.chat_models)
                   for key, provider in PROVIDERS.items()],
        embedding_models=list(EMBEDDING_MODELS), chunk_size=chunk_size, chunk_overlap=chunk_overlap,
    )


class IndexSettings(BaseModel):
    embedding_provider: ProviderId
    embedding_slot: CredentialSlot
    embedding_model: str
    chunk_size: int
    chunk_overlap: int


class CredentialUse(BaseModel):
    provider: ProviderId
    slot: CredentialSlot
    roles: list[str]


class SettingsResponse(BaseModel):
    credentials: list[CredentialUse]
    previous_index: IndexSettings | None
    provider: ProviderId
    embedding_provider: ProviderId
    embedding_slot: CredentialSlot
    chat_models: list[str]
    chat_model: str | None
    effective_chat_model: str
    default_chat_model: str
    embedding_model: str
    embedding_models: list[str]
    chunk_size: int
    chunk_overlap: int
    updated_at: str


# The settings that decide what is stored in the index. Changing one means the draft must be indexed again.
INDEXING_FIELDS = {"embedding_profile", "chunk_size", "chunk_overlap"}


class PipelineSettings(BaseModel):
    """What shapes an answer: the settings a draft is using now, or the snapshot a version was published with."""
    provider: ProviderId
    chat_model: str
    embedding_model: str
    chunk_size: int
    chunk_overlap: int
    top_k: int
    instructions: str

    embedding_profile: EmbeddingProfile
    embedding_slot: CredentialSlot

    def require_supported_embedding(self) -> None:
        try:
            self.embedding_profile.require_match(
                EmbeddingProfile.resolve(self.embedding_profile.provider, self.embedding_model))
        except ValueError as exc:
            raise ServiceError(409, "The indexed embedding profile is unavailable. Select a compatible target.") from exc

    def embedding_settings(self) -> dict:
        return self.model_dump(include={"embedding_profile", "embedding_slot", "embedding_model"})

    def indexing(self) -> IndexProfile:
        return IndexProfile(embedding=self.embedding_profile,
                            chunk_size=self.chunk_size, chunk_overlap=self.chunk_overlap)
