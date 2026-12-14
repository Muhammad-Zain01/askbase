import logging
from time import perf_counter

from openai import OpenAI
from langchain_openai import ChatOpenAI

from app.core.config import EMBEDDING_MODELS, Settings
from app.core.errors import ServiceError
from app.core.providers import PROVIDERS, ProviderId, accepts_chat_model
from app.repositories.provider_repository import ProviderRepository
from app.schemas.settings import PipelineSettings

logger = logging.getLogger("uvicorn.error")


class ModelService:
    def __init__(self, settings: Settings, providers: ProviderRepository):
        self.settings = settings
        self.providers = providers

    def require_provider(self, org_id: str, provider: ProviderId) -> None:
        self.providers.require(org_id, provider)

    def embed(self, org_id: str, texts: list[str], model: str, provider: ProviderId) -> list[list[float]]:
        started = perf_counter()
        if model not in EMBEDDING_MODELS:
            raise ServiceError(422, "Choose a supported embedding model.")
        vectors = []
        batch_size = self.settings.embedding_batch_size
        with OpenAI(**self.providers.options(org_id, provider, timeout=45, max_retries=0)) as client:
            for start in range(0, len(texts), batch_size):
                response = client.embeddings.create(model=PROVIDERS[provider].model_id(model),
                                                    input=texts[start:start + batch_size], encoding_format="float")
                vectors.extend(item.embedding for item in sorted(response.data, key=lambda item: item.index))
        if len(vectors) != len(texts) or any(len(vector) != EMBEDDING_MODELS[model] for vector in vectors):
            raise ServiceError(502, "The model provider returned unexpected embedding dimensions or counts.")
        logger.info("Embeddings count=%d duration_ms=%.0f", len(vectors), (perf_counter() - started) * 1000)
        return vectors

    def chat_model(self, org_id: str, pipeline: PipelineSettings) -> ChatOpenAI:
        provider, model = pipeline.provider, pipeline.chat_model
        if not accepts_chat_model(provider, model):
            raise ServiceError(422, "Choose a chat model for the selected provider.")
        return ChatOpenAI(
            **self.providers.options(org_id, provider, timeout=40, max_retries=0),
            model=PROVIDERS[provider].model_id(model), max_completion_tokens=1400,
            use_responses_api=False, disable_streaming=True,
            extra_body={"response_format": {"type": "json_object"}},
        )
