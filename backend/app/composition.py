"""Create and own one service graph for each API lifespan or Celery worker."""
from collections.abc import AsyncGenerator, Generator
from contextlib import AsyncExitStack, ExitStack, asynccontextmanager, closing, contextmanager
from dataclasses import dataclass
from functools import partial

from celery import Celery
from qdrant_client import QdrantClient
from sqlalchemy import Engine
from starlette.concurrency import run_in_threadpool

from app.agent_access.catalog import Catalog, Workspace
from app.agent_access.change_tools import CHANGE_TOOLS
from app.agent_access.read_tools import READ_TOOLS
from app.agent_access.server import AgentServer
from app.agent_events.stream import ChatPool
from app.channels.adapter import ChannelAdapter
from app.channels.gmail import GmailAdapter
from app.channels.slack import SlackAdapter
from app.channels.telegram import TelegramAdapter
from app.channels.whatsapp import WhatsAppAdapter
from app.controllers.jobs_controller import JobsController
from app.controllers.rag_controller import RagController
from app.controllers.source_controller import SourceController
from app.core.config import Settings
from app.core.rate_limit import RateLimiter
from app.core.visitor_presence import VisitorPresence
from app.core.visitor_updates import VisitorUpdates
from app.db.database import application_engine
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository, DeliveryRepository
from app.repositories.auth_repository import MemberRepository, UserRepository
from app.repositories.connector_repository import ConnectorRepository
from app.repositories.checkpoint_repository import CheckpointRepository
from app.repositories.conversation_repository import ConversationRepository
from app.repositories.dashboard_repository import DashboardRepository
from app.repositories.document_repository import DocumentRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.evaluation_tool_repository import EvaluationToolRepository
from app.repositories.key_action_repository import KeyActionRepository
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.observability_repository import ObservabilityRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.provider_repository import ProviderRepository
from app.repositories.version_repository import VersionRepository
from app.repositories.settings_repository import SettingsRepository
from app.repositories.source_repository import SourceRepository
from app.repositories.tool_repository import ToolRepository
from app.repositories.tool_write_repository import ToolWriteRepository
from app.repositories.usage_repository import UsageRepository
from app.repositories.vector_repository import VectorRepository
from app.repositories.visitor_repository import VisitorRepository
from app.services.answer_tracing import AnswerTracing
from app.services.assistant_service import AssistantService
from app.services.channel_delivery_service import ChannelDeliveryService
from app.services.channel_service import ChannelService
from app.services.auth_service import AuthService
from app.services.conversation_service import ConversationService
from app.services.dashboard_service import DashboardService
from app.services.document_service import DocumentService
from app.services.evaluation_model import EvaluationModel
from app.services.evaluation_service import EvaluationService
from app.services.evaluation_tools import EvaluationTools
from app.services.history_service import HistoryService
from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.ingestion_service import IngestionService
from app.services.key_service import KeyService
from app.services.member_service import MemberService
from app.services.model_service import ModelService
from app.services.observability_service import ObservabilityService
from app.services.organization_service import OrganizationService
from app.services.agent_service import AgentService
from app.services.release_service import ReleaseService
from app.services.version_service import VersionService
from app.services.version_tools import ToolFreezer
from app.services.retrieval_service import RetrievalService
from app.services.settings_service import SettingsService
from app.services.source_service import SourceService
from app.services.tool_service import ToolService
from app.services.usage_pricing import PriceBook
from app.services.usage_service import UsageRecorder
from app.services.visitor_service import VisitorService
from app.services.background_jobs import BackgroundJobs
from app.workers.celery_queue import create_celery, publish_delivery, publish_evaluation, publish_ingestion


# A channel's per-minute allowance for all of its senders together, as a multiple of one sender's allowance.
CHANNEL_LIMIT_MULTIPLE = 5
# Requests a workspace key may make in a minute, so an agent in a loop stops.
AGENT_RATE_LIMIT = 60


def channel_adapters() -> dict[str, ChannelAdapter]:
    """The adapter that speaks each push channel's protocol, by channel kind. A channel kind without an adapter here
    cannot deliver. Each push channel registers its adapter in this mapping."""
    return {"slack": SlackAdapter(), "gmail": GmailAdapter(), "telegram": TelegramAdapter(),
            "whatsapp": WhatsAppAdapter()}


@dataclass(frozen=True, slots=True)
class Services:
    """Shared construction for both processes. No per-request data or SQL sessions."""

    usage: UsageRecorder
    queue: Celery
    engine: Engine
    documents: DocumentRepository
    organization_records: OrganizationRepository
    member_records: MemberRepository
    assistant_records: AssistantRepository
    settings: SettingsService
    vectors: VectorRepository
    channels: ChannelService
    keys: KeyService
    channel_deliveries: ChannelDeliveryService
    checkpoints: CheckpointRepository
    key_actions: KeyActionRepository
    visitors: VisitorService
    updates: VisitorUpdates
    versions: VersionService
    tools: ToolService
    agent: AgentService
    ingestion: IngestionService
    sources: SourceService
    ingestion_jobs: IngestionJobsService
    evaluations: EvaluationService
    members: MemberService
    observability: ObservabilityService
    tracing: AnswerTracing


@contextmanager
def shared_services(config: Settings) -> Generator[Services, None, None]:
    with ExitStack() as stack:
        engine = application_engine(config.database_url)
        stack.callback(engine.dispose)
        queue = stack.enter_context(closing(create_celery(config.redis_url)))
        qdrant = stack.enter_context(closing(QdrantClient(url=config.qdrant_url, timeout=5, check_compatibility=False)))
        web_limit = stack.enter_context(closing(RateLimiter(
            config.redis_url, config.web_rate_limit, message="Too many web requests. Wait a minute.",
        )))

        sender_limit = stack.enter_context(closing(RateLimiter(config.redis_url, config.visitor_rate_limit)))
        channel_limit = stack.enter_context(closing(RateLimiter(
            config.redis_url, config.visitor_rate_limit * CHANNEL_LIMIT_MULTIPLE)))
        daily_limit = stack.enter_context(closing(RateLimiter(config.redis_url, 1, 24 * 60 * 60)))
        updates = VisitorUpdates(config.redis_url)
        stack.callback(updates.publisher.close)
        presence = stack.enter_context(closing(VisitorPresence(config.redis_url, updates)))

        usage = UsageRecorder(UsageRepository(engine), PriceBook.load(config.data_dir))
        records = DocumentRepository(engine)
        vectors = VectorRepository(qdrant, config.data_dir, config.max_chunks)
        providers = ProviderRepository(engine, config.data_dir)
        assistant_records = AssistantRepository(engine)
        settings = SettingsService(SettingsRepository(engine), assistant_records, config, providers)
        models = ModelService(config, providers)
        jobs = IngestionJobRepository(engine)
        version_records = VersionRepository(engine)
        deliveries = DeliveryRepository(engine)
        publish = partial(publish_delivery, queue)
        adapters = channel_adapters()
        channel_records = ChannelRepository(engine)
        key_records = ApiKeyRepository(engine)
        channels = ChannelService(channel_records, key_records, version_records, settings,
                                  deliveries, sender_limit, channel_limit, daily_limit, BackgroundJobs(deliveries, publish, "channels").dispatch,
                                  adapters, config.public_url)
        tool_records, connector_records = ToolRepository(engine), ConnectorRepository(engine)
        versions = VersionService(version_records, vectors, settings, jobs, config.version_retention, usage, channels,
                                  ToolFreezer(tool_records, connector_records))
        member_records = MemberRepository(engine)
        members = MemberService(member_records)
        observability = ObservabilityService(ObservabilityRepository(engine), providers, members, web_limit,
                                             config.langfuse_origins)
        tracing = AnswerTracing(observability.repository, providers, observability.addresses)
        stack.callback(tracing.close)
        retrieval = RetrievalService(models, versions, vectors)
        tools = ToolService(providers, tool_records, members, web_limit, connector_records, retrieval, usage, channel_records,
                            ToolWriteRepository(engine))
        checkpoints = CheckpointRepository(engine)
        key_actions = KeyActionRepository(engine, config.sign_in_audit_days)
        agent = AgentService(models, retrieval, tools, usage, checkpoints, tracing)
        ingestion = IngestionService(DocumentService(config), models, vectors, records, config, settings)
        sources = SourceService(SourceRepository(engine), ingestion, tools)
        organization_records = OrganizationRepository(engine)
        visitors = VisitorService(assistant_records, channels, organization_records, agent, VisitorRepository(engine),
                                  updates, presence)
        yield Services(
            usage=usage,
            queue=queue,
            engine=engine,
            documents=records,
            organization_records=organization_records,
            member_records=member_records,
            assistant_records=assistant_records,
            settings=settings,
            vectors=vectors,
            channels=channels,
            keys=KeyService(key_records, channel_records, key_actions),
            channel_deliveries=ChannelDeliveryService(deliveries, publish, channels, visitors, adapters, checkpoints,
                                                      max(1, config.worker_concurrency // 2)),
            checkpoints=checkpoints,
            key_actions=key_actions,
            visitors=visitors,
            updates=updates,
            versions=versions,
            tools=tools,
            agent=agent,
            ingestion=ingestion,
            sources=sources,
            ingestion_jobs=IngestionJobsService(jobs, ingestion, sources, partial(publish_ingestion, queue), usage),
            evaluations=EvaluationService(EvaluationRepository(engine), agent, EvaluationModel(providers), records,
                                          partial(publish_evaluation, queue), usage,
                                          EvaluationTools(EvaluationToolRepository(engine), tools)),
            members=members,
            observability=observability,
            tracing=tracing,
        )


@dataclass(frozen=True, slots=True)
class ApiServices:
    config: Settings
    shared: Services
    auth: AuthService
    organizations: OrganizationService
    assistants: AssistantService
    channels: ChannelService
    keys: KeyService
    conversations: ConversationService
    visitors: VisitorService
    dashboard: DashboardService
    history: HistoryService
    updates: VisitorUpdates
    visitor_limit: RateLimiter
    agents: AgentServer
    agent_limit: RateLimiter
    chat_pool: ChatPool
    call_pool: ChatPool
    releases: ReleaseService


@asynccontextmanager
async def api_services(config: Settings) -> AsyncGenerator[ApiServices, None]:
    async with AsyncExitStack() as stack:
        shared = stack.enter_context(shared_services(config))
        updates = shared.updates
        stack.push_async_callback(updates.close)
        visitor_limit = stack.enter_context(closing(RateLimiter(config.redis_url, config.visitor_rate_limit)))
        sign_in_limit = stack.enter_context(closing(RateLimiter(
            config.redis_url, config.login_rate_limit, 900, "Too many attempts. Wait a few minutes and try again.",
        )))
        agent_limit = stack.enter_context(closing(RateLimiter(
            config.redis_url, AGENT_RATE_LIMIT, message="This key made too many requests. Wait a minute and try again.",
        )))
        # Drain outstanding turns before closing any resource they can use.
        pool = ChatPool(config.chat_concurrency)
        stack.push_async_callback(run_in_threadpool, pool.close)
        call_pool = ChatPool(config.voice_concurrency, share=max(1, config.voice_concurrency // 2))
        stack.push_async_callback(run_in_threadpool, call_pool.close)

        engine = shared.engine
        visitor_records = shared.visitors.history
        assistant_records = shared.assistant_records
        assistants = AssistantService(assistant_records, shared.settings, config, visitor_records)
        organizations = OrganizationService(
            shared.organization_records, shared.member_records, shared.settings, assistants,
        )
        conversations = ConversationService(ConversationRepository(engine), shared.agent, config.data_dir / "locks/chat")
        dashboard = DashboardService(DashboardRepository(engine), shared.channels, shared.usage)
        history = HistoryService(visitor_records, assistant_records, shared.evaluations, shared.visitors.presence, shared.vectors, shared.versions, shared.tools)
        agents = AgentServer(Catalog(Workspace(
            dashboard=dashboard, history=history, assistants=assistants, versions=shared.versions, channels=shared.channels,
            tools=shared.tools, sources=SourceController(shared.sources, shared.ingestion_jobs),
            documents=RagController(shared.ingestion, shared.ingestion_jobs, config),
            jobs=JobsController(shared.ingestion_jobs, shared.evaluations),
            evaluations=shared.evaluations,
        ), shared.key_actions, (*READ_TOOLS, *CHANGE_TOOLS)))
        await stack.enter_async_context(agents.running())
        yield ApiServices(
            config=config,
            shared=shared,
            auth=AuthService(UserRepository(engine), organizations, sign_in_limit, config),
            organizations=organizations,
            assistants=assistants,
            channels=shared.channels,
            keys=shared.keys,
            conversations=conversations,
            visitors=shared.visitors,
            dashboard=dashboard,
            history=history,
            updates=updates,
            visitor_limit=visitor_limit,
            agents=agents,
            agent_limit=agent_limit,
            chat_pool=pool,
            call_pool=call_pool,
            releases=ReleaseService(config.update_check),
        )
