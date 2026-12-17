"""Non-secret role identities, independent of credential rotation and network endpoints."""

from hashlib import sha256
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

from app.core.config import EMBEDDING_MODELS
from app.core.providers import PROVIDERS, ProviderId, accepts_chat_model

_PROVIDER = TypeAdapter(ProviderId)


class ModelReference(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    provider: ProviderId
    model: str = Field(min_length=3, max_length=200)

    @property
    def transport_id(self) -> str:
        return PROVIDERS[self.provider].model_id(self.model)


class ChatModel(ModelReference):
    """Provider-specific chat identifiers. Evaluation services additionally check supported roles."""

    @classmethod
    def resolve(cls, provider: ProviderId, model: str | None) -> Self:
        name = _PROVIDER.validate_python(provider)
        return cls(provider=name, model=PROVIDERS[name].default_model if model is None else model)

    @model_validator(mode="after")
    def supported(self) -> Self:
        if not accepts_chat_model(self.provider, self.model):
            raise ValueError("Choose a chat model supported by this provider.")
        return self


class EmbeddingProfile(ModelReference):
    # This revision identifies the adapter contract. Both hosted services control their weights.
    revision: str
    dimensions: int = Field(gt=0, strict=True)
    normalization: str
    query_mode: str
    document_mode: str
    preprocessing: str

    @classmethod
    def resolve(cls, provider: ProviderId, model: str) -> Self:
        if provider not in PROVIDERS or "embedding" not in PROVIDERS[provider].roles or model not in EMBEDDING_MODELS:
            raise ValueError("Choose a supported embedding model.")
        return cls(provider=provider, model=model, revision="openai-compatible-v1",
                   dimensions=EMBEDDING_MODELS[model], normalization="provider",
                   query_mode="text", document_mode="text", preprocessing="none")

    def require_match(self, other: "EmbeddingProfile") -> None:
        if self != other:
            raise ValueError("The embedding profile does not match the indexed data.")

    def require_supported(self) -> None:
        self.require_match(self.resolve(self.provider, self.model))


class IndexProfile(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    embedding: EmbeddingProfile
    chunk_size: int
    chunk_overlap: int

    @property
    def fingerprint(self) -> str:
        return sha256(self.model_dump_json().encode()).hexdigest()
