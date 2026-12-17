import logging
from time import perf_counter

import httpx
from langchain_openai import ChatOpenAI
from openai import OpenAI
from openai.types import Embedding
from pydantic import SecretStr

from app.core.config import Settings
from app.core.errors import ServiceError
from app.schemas.model_roles import ChatModel, EmbeddingProfile
from app.repositories.provider_repository import ProviderRepository
from app.schemas.settings import PipelineSettings
from app.services.model_usage import AsyncModelClient, ModelCall, ModelClient
from app.services.native_chat import NativeChat
from app.services.usage_service import current_scope

logger = logging.getLogger("uvicorn.error")


# Qdrant stores single-precision floats. Reject overflows as well as non-finite values.
MAX_FLOAT32 = float.fromhex("0x1.fffffep+127")


def checked_embeddings(rows: list[Embedding], count: int, profile: EmbeddingProfile) -> list[Embedding]:
    error = "The model provider returned an invalid embedding batch."
    if (not isinstance(rows, list) or len(rows) != count
            or any(type(getattr(row, "index", None)) is not int for row in rows)):
        raise ServiceError(502, error)
    ordered = sorted(rows, key=lambda item: item.index)
    for index, row in enumerate(ordered):
        vector = getattr(row, "embedding", None)
        if (row.index != index or not isinstance(vector, list) or len(vector) != profile.dimensions
                or any(type(n) not in (int, float) or not -MAX_FLOAT32 <= n <= MAX_FLOAT32 for n in vector)):
            raise ServiceError(502, error)
    return ordered


class ModelService:
    def __init__(self, settings: Settings, providers: ProviderRepository):
        self.settings = settings
        self.providers = providers

    def require_embedding(self, org_id: str, pipeline: PipelineSettings) -> None:
        pipeline.require_supported_embedding()
        self.providers.require(org_id, pipeline.embedding_profile.provider, pipeline.embedding_slot)

    def embed(self, org_id: str, texts: list[str], pipeline: PipelineSettings) -> list[list[float]]:
        started = perf_counter()
        pipeline.require_supported_embedding()
        profile = pipeline.embedding_profile
        provider, model = profile.provider, profile.model
        vectors = []
        batch_size = self.settings.embedding_batch_size
        scope = current_scope(org_id)
        operation = "embed_document" if scope.channel in ("ingestion", "import", "reindex") else "embed_query"
        options = self.providers.options(org_id, provider, pipeline.embedding_slot, timeout=45, max_retries=0)
        with OpenAI(**options, http_client=ModelClient(ModelCall(scope, provider, operation, model))) as client:
            for start in range(0, len(texts), batch_size):
                batch = texts[start:start + batch_size]
                response = client.embeddings.create(model=profile.transport_id, input=batch, encoding_format="float")
                vectors.extend(item.embedding for item in checked_embeddings(response.data, len(batch), profile))
        logger.info("Embeddings count=%d duration_ms=%.0f", len(vectors), (perf_counter() - started) * 1000)
        return vectors

    def chat_model(self, org_id: str, pipeline: PipelineSettings) -> ChatOpenAI | NativeChat:
        provider, model = pipeline.provider, pipeline.chat_model
        try:
            reference = ChatModel.resolve(provider, model)
        except ValueError as exc:
            raise ServiceError(422, "Choose a chat model for the selected provider.") from exc
        if provider in ("anthropic", "gemini"):
            return NativeChat(reference=reference, credential=SecretStr(self.providers.require(org_id, provider)),
                              scope=current_scope(org_id), root_async_client=httpx.AsyncClient(timeout=40, trust_env=False),
                              disable_streaming=True)
        return ChatOpenAI(
            **self.providers.options(org_id, provider, timeout=40, max_retries=0),
            model=reference.transport_id, max_completion_tokens=1400,
            http_async_client=AsyncModelClient(ModelCall(current_scope(org_id), provider, "answer", model)),
            use_responses_api=False, disable_streaming=True,
            extra_body={"response_format": {"type": "json_object"}},
        )
