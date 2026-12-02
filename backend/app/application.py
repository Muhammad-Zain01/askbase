from app.controllers.evaluation_controller import EvaluationController
from app.repositories.evaluation_repository import EvaluationRepository
from app.services.evaluation_service import EvaluationService
from app.services.ragas_service import RagasService
from app.routers.evaluation_router import router as evaluation_router
from contextlib import asynccontextmanager
from functools import partial

from fastapi import FastAPI
from qdrant_client import QdrantClient

from app.controllers.jobs_controller import JobsController
from app.controllers.rag_controller import RagController
from app.core.config import Settings
from app.core.errors import register_error_handlers
from app.repositories.vector_repository import VectorRepository
from app.repositories.document_repository import DocumentRepository
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.routers.rag_router import router
from app.routers.jobs_router import router as jobs_router
from app.services.document_service import DocumentService
from app.services.ingestion_service import IngestionService
from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.model_service import ModelService
from app.services.rag_service import RagService
from app.controllers.source_controller import SourceController
from app.repositories.source_repository import SourceRepository
from app.services.source_service import SourceService
from app.routers.source_router import router as source_router
from app.controllers.session_controller import SessionController
from app.controllers.conversation_controller import ConversationController
from app.controllers.settings_controller import SettingsController
from app.repositories.conversation_repository import ConversationRepository
from app.repositories.settings_repository import SettingsRepository
from app.services.conversation_service import ConversationService
from app.services.settings_service import SettingsService
from app.routers.session_router import router as session_router
from app.routers.conversation_router import router as conversation_router
from app.routers.settings_router import router as settings_router
from app.workers.celery_queue import create_celery, publish_evaluation, publish_ingestion


def create_app(settings: Settings | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        config = settings or Settings.from_env()
        models = ModelService(config)
        database = QdrantClient(url=config.qdrant_url, timeout=5, check_compatibility=False)
        records = None
        queue = create_celery(config.redis_url)
        try:
            vectors = VectorRepository(database, config)
            records = DocumentRepository(config.data_dir / "rag.sqlite3", recover_ingestion=False)
            runtime_settings = SettingsService(SettingsRepository(records.engine, config), config)
            models.runtime_settings = runtime_settings
            ingestion = IngestionService(DocumentService(config, runtime_settings), models, vectors, records, config)
            conversations = ConversationService(ConversationRepository(records.sessions), RagService(models, vectors))
            sources = SourceService(SourceRepository(records.engine), ingestion)
            ingestion_jobs = IngestionJobsService(IngestionJobRepository(records.engine), ingestion, sources, partial(publish_ingestion, queue))
            app.state.rag_controller = RagController(ingestion, ingestion_jobs, config)
            app.state.source_controller = SourceController(sources, ingestion_jobs)
            app.state.session_controller = SessionController(conversations)
            app.state.conversation_controller = ConversationController(conversations)
            app.state.settings_controller = SettingsController(runtime_settings)
            evaluations = EvaluationService(EvaluationRepository(records.engine), records, conversations.rag,
                                            RagasService(config), config, runtime_settings, partial(publish_evaluation, queue))
            app.state.evaluation_controller = EvaluationController(evaluations)
            app.state.jobs_controller = JobsController(ingestion_jobs, evaluations)
            yield
        finally:
            if records:
                records.close()
            database.close()
            await models.close()
            queue.close()

    app = FastAPI(title="RAG Project", lifespan=lifespan)
    register_error_handlers(app)
    app.include_router(router)
    app.include_router(session_router)
    app.include_router(conversation_router)
    app.include_router(settings_router)
    app.include_router(evaluation_router)
    app.include_router(source_router)
    app.include_router(jobs_router)
    return app
