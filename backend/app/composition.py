"""Application services shared by the HTTP and worker processes."""
from dataclasses import dataclass

from app.core.rate_limit import RateLimiter
from app.repositories.auth_repository import MemberRepository
from app.repositories.provider_repository import ProviderRepository
from app.repositories.tool_repository import ToolRepository
from app.services.member_service import MemberService
from app.services.tool_service import ToolService
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.document_repository import DocumentRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.release_repository import ReleaseRepository
from app.repositories.settings_repository import SettingsRepository
from app.repositories.source_repository import SourceRepository
from app.repositories.vector_repository import VectorRepository
from app.services.document_service import DocumentService
from app.services.evaluation_service import EvaluationService
from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.ingestion_service import IngestionService
from app.services.model_service import ModelService
from app.services.retrieval_service import RetrievalService
from app.services.rag_service import RagService
from app.services.release_service import ReleaseService
from app.services.ragas_service import RagasService
from app.services.settings_service import SettingsService
from app.services.source_service import SourceService


@dataclass(frozen=True)
class Services:
    settings: SettingsService
    vectors: VectorRepository
    releases: ReleaseService
    rag: RagService
    ingestion: IngestionService
    sources: SourceService
    ingestion_jobs: IngestionJobsService
    evaluations: EvaluationService
    members: MemberService


def build_services(config, records: DocumentRepository, database, send_ingestion, send_evaluation):
    engine = records.engine
    vectors = VectorRepository(database, config.data_dir, config.max_chunks)
    providers = ProviderRepository(engine, config.data_dir)
    settings = SettingsService(SettingsRepository(engine), AssistantRepository(engine), config, providers)
    models = ModelService(config, providers)
    jobs = IngestionJobRepository(engine)
    releases = ReleaseService(ReleaseRepository(engine), vectors, settings, jobs, config.release_retention)
    members = MemberService(MemberRepository(engine))
    web_limit = RateLimiter(config.redis_url, config.web_rate_limit, message="Too many web requests. Wait a minute.")
    tools = ToolService(providers, ToolRepository(engine), members, web_limit)
    rag = RagService(models, RetrievalService(models, releases, vectors), tools)
    ingestion = IngestionService(DocumentService(config), models, vectors, records, config, settings)
    sources = SourceService(SourceRepository(engine), ingestion, tools)
    ingestion_jobs = IngestionJobsService(jobs, ingestion, sources, send_ingestion)
    evaluations = EvaluationService(EvaluationRepository(engine), records, rag, RagasService(providers),
                                    releases, send_evaluation)
    return Services(settings, vectors, releases, rag, ingestion, sources, ingestion_jobs, evaluations, members)
