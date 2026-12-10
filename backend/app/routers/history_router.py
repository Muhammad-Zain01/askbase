from typing import Annotated

from fastapi import APIRouter, Query

from app.controllers.history_controller import HistoryController
from app.dependencies import ORG_PREFIX, OrgId, state_dependency
from app.schemas.history import AnswerStatus, ExchangePage, ExchangeResponse, PromoteInput

router = APIRouter(prefix=f"{ORG_PREFIX}/visitors", tags=["Visitor history"])
Controller = Annotated[HistoryController, state_dependency("history_controller")]


@router.get("", response_model=ExchangePage)
def list_exchanges(org_id: OrgId, controller: Controller, status: AnswerStatus | None = None,
                   feedback: Annotated[str | None, Query(pattern="^(up|down)$")] = None,
                   release: Annotated[int | None, Query(ge=1)] = None,
                   limit: Annotated[int, Query(ge=1, le=100)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    return controller.list(org_id, status=status, feedback=feedback, release=release, limit=limit, offset=offset)


@router.get("/{exchange_id}", response_model=ExchangeResponse)
def get_exchange(org_id: OrgId, exchange_id: str, controller: Controller):
    return controller.get(org_id, exchange_id)


@router.get("/{exchange_id}/conversation", response_model=list[ExchangeResponse])
def get_conversation(org_id: OrgId, exchange_id: str, controller: Controller):
    return controller.conversation(org_id, exchange_id)


@router.post("/{exchange_id}/promote", response_model=ExchangeResponse)
def promote_exchange(org_id: OrgId, exchange_id: str, body: PromoteInput, controller: Controller):
    return controller.promote(org_id, exchange_id, body)
