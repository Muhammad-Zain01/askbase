from typing import Annotated

from fastapi import APIRouter, Path, Query, Request
from fastapi.responses import StreamingResponse

from app.core.errors import ServiceError
from app.core.roles import at_least
from app.dependencies import ORG_PREFIX, MemberAccess, OrgId, current_user
from app.http_providers import AuthControllerDep, HistoryControllerDep, MemberControllerDep, VisitorUpdatesDep
from app.schemas.history import (
    AnswerStatus,
    ConversationPage,
    ConversationResponse,
    ExchangePage,
    ExchangePassage,
    ExchangeResponse,
    PromoteInput,
    StepResponse,
)

router = APIRouter(prefix=f"{ORG_PREFIX}/visitors", tags=["Visitor history"])


@router.get("", response_model=ExchangePage)
def list_exchanges(access: MemberAccess, controller: HistoryControllerDep, status: AnswerStatus | None = None,
                   feedback: Annotated[str | None, Query(pattern="^(up|down)$")] = None,
                   version: Annotated[int | None, Query(ge=1)] = None,
                   limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    return controller.list(access.org_id, status=status, feedback=feedback, version=version, limit=limit, offset=offset,
                           admin=at_least(access.role, "admin"))


@router.get("/conversations", response_model=ConversationPage)
def list_conversations(org_id: OrgId, controller: HistoryControllerDep,
                       channel_id: Annotated[str | None, Query(min_length=1, max_length=64)] = None,
                       feedback: Annotated[str | None, Query(pattern="^down$")] = None,
                       limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    return controller.conversations(org_id, channel_id=channel_id, feedback=feedback, limit=limit, offset=offset)


@router.get("/conversations/{conversation_id}", response_model=ConversationResponse)
def get_conversation(access: MemberAccess, conversation_id: str, controller: HistoryControllerDep):
    return controller.conversation(access.org_id, conversation_id, admin=at_least(access.role, "admin"))


@router.get("/updates", include_in_schema=False)
def stream_updates(org_id: OrgId, request: Request, auth: AuthControllerDep,
                   members: MemberControllerDep, updates: VisitorUpdatesDep):
    def authorize():
        user = current_user(request, auth)
        members.role_in(org_id, user["id"])

    async def events():
        try:
            async for event in updates.stream(org_id, authorize):
                yield event
        except ServiceError:
            return

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/{exchange_id}", response_model=ExchangeResponse)
def get_exchange(access: MemberAccess, exchange_id: str, controller: HistoryControllerDep):
    return controller.get(access.org_id, exchange_id, admin=at_least(access.role, "admin"))


@router.get("/{exchange_id}/steps/{step_index}", response_model=StepResponse)
def get_step_response(access: MemberAccess, exchange_id: str, step_index: Annotated[int, Path(ge=0)], controller: HistoryControllerDep):
    return controller.step_response(access.org_id, exchange_id, step_index, admin=at_least(access.role, "admin"))


@router.get("/{exchange_id}/sources/{source_index}", response_model=ExchangePassage)
def get_source_passage(org_id: OrgId, exchange_id: str, source_index: Annotated[int, Path(ge=0)], controller: HistoryControllerDep):
    return controller.source_passage(org_id, exchange_id, source_index)


@router.post("/{exchange_id}/promote", response_model=ExchangeResponse)
def promote_exchange(access: MemberAccess, exchange_id: str, body: PromoteInput, controller: HistoryControllerDep):
    return controller.promote(access.org_id, exchange_id, body, admin=at_least(access.role, "admin"))
