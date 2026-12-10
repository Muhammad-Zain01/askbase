from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.controllers.session_controller import SessionController
from app.dependencies import ORG_PREFIX, OrgId, state_dependency
from app.schemas.conversation import SessionCreate, SessionResponse, SessionUpdate

router = APIRouter(prefix=f"{ORG_PREFIX}/sessions", tags=["Sessions"])
Controller = Annotated[SessionController, state_dependency("session_controller")]


@router.post("", response_model=SessionResponse, status_code=201)
def create_session(org_id: OrgId, body: SessionCreate, controller: Controller):
    return controller.create(org_id, body)


@router.get("", response_model=list[SessionResponse])
def list_sessions(org_id: OrgId, controller: Controller, limit: Annotated[int, Query(ge=1, le=100)] = 50,
                  offset: Annotated[int, Query(ge=0)] = 0):
    return controller.list(org_id, limit, offset)


@router.get("/{session_id}", response_model=SessionResponse)
def get_session(org_id: OrgId, session_id: str, controller: Controller):
    return controller.get(org_id, session_id)


@router.patch("/{session_id}", response_model=SessionResponse)
def update_session(org_id: OrgId, session_id: str, body: SessionUpdate, controller: Controller):
    return controller.update(org_id, session_id, body)


@router.delete("/{session_id}", status_code=204)
def delete_session(org_id: OrgId, session_id: str, controller: Controller):
    controller.delete(org_id, session_id)
    return Response(status_code=204)
