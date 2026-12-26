"""FastAPI owns request-scoped controller construction and caches each provider per request."""
from typing import Annotated

from fastapi import Depends, Header, HTTPException, Request

from app.agent_access.server import AgentServer
from app.composition import ApiServices
from app.controllers.assistant_controller import AssistantController
from app.controllers.channel_controller import ChannelController
from app.controllers.auth_controller import AuthController
from app.controllers.conversation_controller import ConversationController
from app.controllers.evaluation_controller import EvaluationController
from app.controllers.history_controller import HistoryController
from app.controllers.jobs_controller import JobsController
from app.controllers.member_controller import MemberController
from app.controllers.organization_controller import OrganizationController
from app.controllers.rag_controller import RagController
from app.controllers.version_controller import VersionController
from app.controllers.session_controller import SessionController
from app.controllers.settings_controller import SettingsController
from app.controllers.source_controller import SourceController
from app.controllers.vapi_controller import VapiController
from app.controllers.visitor_controller import VisitorController
from app.core.config import Settings
from app.core.errors import ServiceError
from app.core.origin_guard import own_origin
from app.core.visitor_updates import VisitorUpdates
from app.schemas.channels import ChannelKind
from app.services.dashboard_service import DashboardService
from app.services.key_service import KeyAccess, KeyService, WorkspaceAccess
from app.services.observability_service import ObservabilityService
from app.services.release_service import ReleaseService
from app.services.tool_service import ToolService


async def get_services(request: Request) -> ApiServices:
    """The only HTTP boundary that reads the service graph supplied by lifespan."""
    return request.state.services


Api = Annotated[ApiServices, Depends(get_services)]


async def get_config(api: Api) -> Settings:
    return api.config


async def get_visitor_updates(api: Api) -> VisitorUpdates:
    return api.updates


async def get_tools(api: Api) -> ToolService:
    return api.shared.tools


async def get_observability(api: Api) -> ObservabilityService:
    return api.shared.observability


async def get_vapi_controller(api: Api) -> VapiController:
    return VapiController(api.visitors, api.channels, api.visitor_limit, api.channels.daily_limit, api.call_pool)


async def get_keys(api: Api) -> KeyService:
    return api.keys


async def get_agents(api: Api) -> AgentServer:
    return api.agents


async def get_releases(api: Api) -> ReleaseService:
    return api.releases


async def get_assistant_controller(api: Api) -> AssistantController:
    return AssistantController(api.assistants)


async def get_channel_controller(api: Api) -> ChannelController:
    return ChannelController(api.channels)


async def get_auth_controller(api: Api) -> AuthController:
    return AuthController(api.auth)


async def get_conversation_controller(api: Api) -> ConversationController:
    return ConversationController(api.conversations, api.chat_pool)


async def get_evaluation_controller(api: Api) -> EvaluationController:
    return EvaluationController(api.shared.evaluations)


async def get_dashboard(api: Api) -> DashboardService:
    return api.dashboard


async def get_history_controller(api: Api) -> HistoryController:
    return HistoryController(api.history)


async def get_jobs_controller(api: Api) -> JobsController:
    return JobsController(api.shared.ingestion_jobs, api.shared.evaluations)


async def get_member_controller(api: Api) -> MemberController:
    return MemberController(api.shared.members)


async def get_organization_controller(api: Api) -> OrganizationController:
    return OrganizationController(api.organizations)


async def get_rag_controller(api: Api) -> RagController:
    return RagController(api.shared.ingestion, api.shared.ingestion_jobs, api.config)


async def get_version_controller(api: Api) -> VersionController:
    return VersionController(api.shared.versions)


async def get_session_controller(api: Api) -> SessionController:
    return SessionController(api.conversations)


async def get_settings_controller(api: Api) -> SettingsController:
    return SettingsController(api.shared.settings, api.shared.ingestion_jobs)


async def get_source_controller(api: Api) -> SourceController:
    return SourceController(api.shared.sources, api.shared.ingestion_jobs)


async def get_visitor_controller(api: Api) -> VisitorController:
    return VisitorController(api.visitors, api.channels, api.visitor_limit, api.chat_pool)


ConfigDep = Annotated[Settings, Depends(get_config)]
VisitorUpdatesDep = Annotated[VisitorUpdates, Depends(get_visitor_updates)]
ObservabilityDep = Annotated[ObservabilityService, Depends(get_observability)]
VapiControllerDep = Annotated[VapiController, Depends(get_vapi_controller)]
KeysDep = Annotated[KeyService, Depends(get_keys)]
AgentsDep = Annotated[AgentServer, Depends(get_agents)]
ReleasesDep = Annotated[ReleaseService, Depends(get_releases)]
ToolsDep = Annotated[ToolService, Depends(get_tools)]
AssistantControllerDep = Annotated[AssistantController, Depends(get_assistant_controller)]
ChannelControllerDep = Annotated[ChannelController, Depends(get_channel_controller)]
AuthControllerDep = Annotated[AuthController, Depends(get_auth_controller)]
ConversationControllerDep = Annotated[ConversationController, Depends(get_conversation_controller)]
EvaluationControllerDep = Annotated[EvaluationController, Depends(get_evaluation_controller)]
DashboardDep = Annotated[DashboardService, Depends(get_dashboard)]
HistoryControllerDep = Annotated[HistoryController, Depends(get_history_controller)]
JobsControllerDep = Annotated[JobsController, Depends(get_jobs_controller)]
MemberControllerDep = Annotated[MemberController, Depends(get_member_controller)]
OrganizationControllerDep = Annotated[OrganizationController, Depends(get_organization_controller)]
RagControllerDep = Annotated[RagController, Depends(get_rag_controller)]
VersionControllerDep = Annotated[VersionController, Depends(get_version_controller)]
SessionControllerDep = Annotated[SessionController, Depends(get_session_controller)]
SettingsControllerDep = Annotated[SettingsController, Depends(get_settings_controller)]
SourceControllerDep = Annotated[SourceController, Depends(get_source_controller)]
VisitorControllerDep = Annotated[VisitorController, Depends(get_visitor_controller)]


Authorization = Annotated[str | None, Header()]


def bearer(authorization: str | None) -> str | None:
    scheme, _, key = (authorization or "").partition(" ")
    return key.strip() or None if scheme.lower() == "bearer" else None


def key_for(kind: ChannelKind):
    def resolve(keys: KeysDep, authorization: Authorization = None) -> KeyAccess:
        """The channel an API key belongs to, or a refusal. Every route that takes a key depends on this and says which
        kind of channel it serves. No route takes both a key and a signed-in user."""
        key = bearer(authorization)
        if key is None:
            raise ServiceError(401, "Send your API key as: Authorization: Bearer <key>.")
        access = keys.authenticate(key)
        if access.channel_kind != kind:
            raise ServiceError(403, "This key belongs to a different kind of channel.")
        return access

    return resolve


VapiKeyDep = Annotated[KeyAccess, Depends(key_for("vapi"))]
ApiKeyDep = Annotated[KeyAccess, Depends(key_for("api"))]


async def own_site_only(request: Request, config: ConfigDep) -> None:
    """Agents send no Origin. A browser does, and no other website has a reason to call."""
    origin = request.headers.get("origin")
    if origin and not own_origin(request, origin, config.public_url):
        raise ServiceError(403, "This origin cannot call AskBase.")


def workspace_key(api: Api, authorization: Authorization = None) -> WorkspaceAccess:
    """What the agent's key allows, or a refusal. Only the agents' own route accepts this kind of key."""
    key = bearer(authorization)
    try:
        if key is None:
            raise ServiceError(401, "Send a workspace key as: Authorization: Bearer <key>.")
        access = api.keys.authenticate_workspace(key)
    except ServiceError as error:
        # The header tells an agent that a key is missing. It names no sign-in page, because there is none.
        raise HTTPException(error.status_code, error.detail, {"WWW-Authenticate": "Bearer"}) from None
    api.agent_limit.hit("agent", access.key_id)
    return access


WorkspaceKeyDep = Annotated[WorkspaceAccess, Depends(workspace_key)]
