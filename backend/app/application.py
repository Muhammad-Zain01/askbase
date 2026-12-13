from contextlib import asynccontextmanager
from functools import partial
from urllib.parse import urlsplit

from fastapi import FastAPI
from qdrant_client import QdrantClient

from app.controllers.assistant_controller import AssistantController
from app.controllers.auth_controller import AuthController
from app.controllers.conversation_controller import ConversationController
from app.controllers.evaluation_controller import EvaluationController
from app.controllers.history_controller import HistoryController
from app.controllers.jobs_controller import JobsController
from app.controllers.member_controller import MemberController
from app.controllers.organization_controller import OrganizationController
from app.controllers.rag_controller import RagController
from app.controllers.release_controller import ReleaseController
from app.controllers.session_controller import SessionController
from app.controllers.settings_controller import SettingsController
from app.controllers.source_controller import SourceController
from app.controllers.visitor_controller import VisitorController
from app.core.config import Settings
from app.core.errors import register_error_handlers
from app.core.origin_guard import install_origin_guard
from app.core.rate_limit import RateLimiter
from app.core.visitor_presence import VisitorPresence
from app.core.visitor_updates import VisitorUpdates
from app.frontend import serve_frontend
from app.repositories.assistant_repository import ApiKeyRepository, AssistantRepository
from app.repositories.auth_repository import MemberRepository, UserRepository
from app.repositories.conversation_repository import ConversationRepository
from app.repositories.document_repository import DocumentRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.release_repository import ReleaseRepository
from app.repositories.settings_repository import SettingsRepository
from app.repositories.source_repository import SourceRepository
from app.repositories.vector_repository import VectorRepository
from app.repositories.visitor_repository import VisitorRepository
from app.routers.assistant_router import router as assistant_router
from app.routers.auth_router import router as auth_router
from app.routers.conversation_router import router as conversation_router
from app.routers.evaluation_router import router as evaluation_router
from app.routers.history_router import router as history_router
from app.routers.jobs_router import router as jobs_router
from app.routers.member_router import router as member_router
from app.routers.organization_router import router as organization_router
from app.routers.tool_router import router as tool_router
from app.routers.rag_router import router as rag_router
from app.routers.release_router import router as release_router
from app.routers.session_router import router as session_router
from app.routers.settings_router import router as settings_router
from app.routers.source_router import router as source_router
from app.routers.visitor_router import router as visitor_router
from app.services.assistant_service import AssistantService
from app.services.auth_service import AuthService
from app.services.conversation_service import ConversationService
from app.services.document_service import DocumentService
from app.services.evaluation_service import EvaluationService
from app.services.history_service import HistoryService
from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.ingestion_service import IngestionService
from app.services.member_service import MemberService
from app.services.model_service import ModelService
from app.services.organization_service import OrganizationService
from app.services.ragas_service import RagasService
from app.services.rag_service import RagService
from app.services.release_service import ReleaseService
from app.services.settings_service import SettingsService
from app.services.source_service import SourceService
from app.services.visitor_service import VisitorService
from app.workers.celery_queue import create_celery, publish_evaluation, publish_ingestion


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if config.public_url:
            url = urlsplit(config.public_url)
            if (url.scheme != "https" or not url.hostname or url.path or url.query or url.fragment
                    or url.username or url.password):
                raise RuntimeError("ASKBASE_PUBLIC_URL must be an HTTPS origin such as https://askbase.example.com.")
        app.state.config = config
        database = QdrantClient(url=config.qdrant_url, timeout=5, check_compatibility=False)
        records = None
        app.state.visitor_updates = VisitorUpdates(config.redis_url)
        visitor_presence = VisitorPresence(config.redis_url, app.state.visitor_updates)
        queue = create_celery(config.redis_url)
        limiter = RateLimiter(config.redis_url, config.visitor_rate_limit)
        sign_in_limiter = RateLimiter(config.redis_url, config.login_rate_limit, 900,
                                      "Too many attempts. Wait a few minutes and try again.")
        try:
            vectors = VectorRepository(database, config.data_dir, config.max_chunks)
            records = DocumentRepository(config.data_dir / "rag.sqlite3")
            assistant_records = AssistantRepository(records.engine)
            visitor_records = VisitorRepository(records.engine)
            settings_service = SettingsService(SettingsRepository(records.engine), assistant_records, config)
            models = ModelService(config, settings_service.providers)
            job_records = IngestionJobRepository(records.engine)
            releases = ReleaseService(ReleaseRepository(records.engine), vectors, settings_service, job_records,
                                      config.release_retention)
            rag = RagService(models, vectors, releases)
            app.state.tools = rag.tools
            ingestion = IngestionService(DocumentService(config), models, vectors, records, config, settings_service)
            conversations = ConversationService(ConversationRepository(records.engine), rag)
            sources = SourceService(SourceRepository(records.engine), ingestion, rag.tools)
            ingestion_jobs = IngestionJobsService(job_records, ingestion, sources, partial(publish_ingestion, queue))
            evaluations = EvaluationService(EvaluationRepository(records.engine), records, rag, RagasService(settings_service.providers),
                                            releases, partial(publish_evaluation, queue))
            organization_records = OrganizationRepository(records.engine)
            assistants = AssistantService(assistant_records, ApiKeyRepository(records.engine), vectors,
                                          settings_service, config, visitor_records)
            users = UserRepository(records.engine)
            members = MemberRepository(records.engine)
            organizations = OrganizationService(organization_records, members, settings_service, assistants)
            app.state.auth_controller = AuthController(AuthService(users, organizations, sign_in_limiter, config))
            app.state.member_controller = MemberController(MemberService(members))
            app.state.organization_controller = OrganizationController(organizations)
            app.state.assistant_controller = AssistantController(assistants)
            app.state.visitor_controller = VisitorController(
                VisitorService(assistant_records, organization_records, vectors, rag, visitor_records, app.state.visitor_updates,
                               visitor_presence), assistants, limiter)
            app.state.rag_controller = RagController(ingestion, ingestion_jobs, config)
            app.state.source_controller = SourceController(sources, ingestion_jobs)
            app.state.session_controller = SessionController(conversations)
            app.state.conversation_controller = ConversationController(conversations)
            app.state.settings_controller = SettingsController(settings_service, ingestion_jobs)
            app.state.release_controller = ReleaseController(releases)
            app.state.evaluation_controller = EvaluationController(evaluations)
            app.state.history_controller = HistoryController(
                HistoryService(visitor_records, assistant_records, evaluations, visitor_presence, vectors))
            app.state.jobs_controller = JobsController(ingestion_jobs, evaluations)
            yield
        finally:
            if records:
                records.close()
            database.close()
            queue.close()
            if hasattr(app.state, "tools"):
                app.state.tools.limiter.close()
            limiter.close()
            sign_in_limiter.close()
            visitor_presence.close()
            await app.state.visitor_updates.close()

    app = FastAPI(title="AskBase", lifespan=lifespan)
    register_error_handlers(app)
    install_origin_guard(app, config.public_url)
    for router in (tool_router, auth_router, member_router, organization_router, rag_router, session_router, conversation_router, settings_router,
                   release_router, assistant_router, history_router, evaluation_router, source_router, jobs_router, visitor_router):
        app.include_router(router)
    serve_frontend(app, config.frontend_dir)
    return app
