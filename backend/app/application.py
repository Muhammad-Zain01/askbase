from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import TypedDict
from urllib.parse import urlsplit

from fastapi import FastAPI

from app.composition import ApiServices, api_services
from app.core.config import Settings
from app.core.errors import register_error_handlers
from app.core.origin_guard import install_origin_guard
from app.frontend import serve_frontend
from app.routers.assistant_router import router as assistant_router
from app.routers.channel_router import router as channel_router
from app.routers.channel_webhook_router import router as channel_webhook_router
from app.routers.auth_router import router as auth_router
from app.routers.conversation_router import router as conversation_router
from app.routers.evaluation_router import router as evaluation_router
from app.routers.dashboard_router import router as dashboard_router
from app.routers.history_router import router as history_router
from app.routers.jobs_router import router as jobs_router
from app.routers.key_router import router as key_router
from app.routers.mcp_router import router as mcp_router
from app.routers.member_router import router as member_router
from app.routers.observability_router import router as observability_router
from app.routers.openai_router import router as openai_router
from app.routers.organization_router import router as organization_router
from app.routers.rag_router import router as rag_router
from app.routers.release_router import router as release_router
from app.routers.vapi_router import router as vapi_router
from app.routers.version_router import router as version_router
from app.routers.session_router import router as session_router
from app.routers.settings_router import router as settings_router
from app.routers.source_router import router as source_router
from app.routers.tool_router import router as tool_router
from app.routers.visitor_router import router as visitor_router


class LifespanState(TypedDict):
    services: ApiServices


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[LifespanState, None]:
        if config.public_url:
            url = urlsplit(config.public_url)
            if (url.scheme != "https" or not url.hostname or url.path or url.query or url.fragment
                    or url.username or url.password):
                raise RuntimeError("ASKBASE_PUBLIC_URL must be an HTTPS origin such as https://askbase.example.com.")
        async with api_services(config) as services:
            yield {"services": services}

    app = FastAPI(title="AskBase", lifespan=lifespan)
    register_error_handlers(app)
    install_origin_guard(app, config.public_url)
    for router in (
        tool_router, auth_router, member_router, organization_router, rag_router, session_router,
        dashboard_router, conversation_router, settings_router, version_router, assistant_router, channel_router, key_router, vapi_router, channel_webhook_router, history_router,
        evaluation_router, source_router, jobs_router, visitor_router, openai_router, release_router, observability_router, mcp_router,
    ):
        app.include_router(router)
    serve_frontend(app, config.frontend_dir)
    return app
