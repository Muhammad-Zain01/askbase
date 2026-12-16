from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

from app.core.config import EMBEDDING_MODELS
from app.core.providers import PROVIDERS, ProviderId, accepts_chat_model, provider_model

# Semantic compares meaning only. Hybrid also matches exact words and codes.
SearchMode = Literal["semantic", "hybrid"]


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: ProviderId | None = None
    api_key: SecretStr | None = Field(default=None, min_length=1, max_length=1024)
    chat_model: str | None = Field(default=None, max_length=200)
    embedding_model: str | None = None
    chunk_size: int | None = Field(default=None, ge=200, le=8000, strict=True)
    chunk_overlap: int | None = Field(default=None, ge=0, le=7999, strict=True)
    search_mode: SearchMode | None = None

    @field_validator("chat_model")
    @classmethod
    def clean_model(cls, value: str | None) -> str | None:
        value = value.strip() if value else None
        return provider_model(value) if value else None

    @field_validator("api_key")
    @classmethod
    def valid_api_key(cls, value: SecretStr | None) -> SecretStr:
        if value is None or not value.get_secret_value().strip() or any(char.isspace() for char in value.get_secret_value()):
            raise ValueError("Enter a valid provider API key.")
        return value

    @field_validator("provider", "embedding_model", "chunk_size", "chunk_overlap", "search_mode")
    @classmethod
    def not_null(cls, value):
        if value is None:
            raise ValueError("This setting cannot be null.")
        return value

    @field_validator("embedding_model")
    @classmethod
    def known_embedding_model(cls, value: str) -> str:
        if value not in EMBEDDING_MODELS:
            raise ValueError("Choose one of the supported embedding models.")
        return value


class OrganizationSetup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: ProviderId
    api_key: SecretStr = Field(min_length=1, max_length=1024)
    chat_model: str = Field(max_length=200)
    embedding_model: str = "openai/text-embedding-3-small"
    chunk_size: int = Field(default=1000, ge=200, le=8000, strict=True)
    chunk_overlap: int = Field(default=150, ge=0, le=7999, strict=True)
    search_mode: SearchMode = "hybrid"

    @model_validator(mode="after")
    def validate_setup(self):
        SettingsUpdate(**self.model_dump())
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


class SetupOptions(BaseModel):
    providers: list[ProviderOption]
    embedding_models: list[str]
    chunk_size: int
    chunk_overlap: int


def setup_options(chunk_size: int, chunk_overlap: int) -> SetupOptions:
    return SetupOptions(
        providers=[ProviderOption(id=key, name=provider.name, chat_models=provider.chat_models)
                   for key, provider in PROVIDERS.items()],
        embedding_models=list(EMBEDDING_MODELS), chunk_size=chunk_size, chunk_overlap=chunk_overlap,
    )


class SettingsResponse(BaseModel):
    provider: ProviderId
    configured_providers: list[ProviderId]
    chat_models: list[str]
    chat_model: str | None
    effective_chat_model: str
    default_chat_model: str
    embedding_model: str
    embedding_models: list[str]
    chunk_size: int
    chunk_overlap: int
    search_mode: SearchMode
    updated_at: str


# The settings that decide what is stored in the index. Changing one means the draft must be indexed again.
INDEXING_FIELDS = {"provider", "embedding_model", "chunk_size", "chunk_overlap", "search_mode"}


class PipelineSettings(BaseModel):
    """What shapes an answer: the settings a draft is using now, or the snapshot a release was published with."""
    provider: ProviderId
    chat_model: str
    embedding_model: str
    chunk_size: int
    chunk_overlap: int
    # Releases and reports saved before this setting existed searched by meaning only.
    search_mode: SearchMode = "semantic"
    top_k: int
    instructions: str

    def indexing(self) -> dict:
        return self.model_dump(include=INDEXING_FIELDS)
