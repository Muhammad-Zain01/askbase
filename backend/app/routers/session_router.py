from typing import Annotated
from fastapi import APIRouter, Depends, Query, Response
from app.controllers.session_controller import SessionController
from app.dependencies import get_session_controller
from app.schemas.conversation import SessionCreate, SessionUpdate, SessionResponse

router = APIRouter(prefix="/api/sessions", tags=["Sessions"])
Controller = Annotated[SessionController, Depends(get_session_controller)]


@router.post("", response_model=SessionResponse, status_code=201)
def create_session(body: SessionCreate, controller: Controller):
    return controller.create(body)


@router.get("", response_model=list[SessionResponse])
def list_sessions(controller: Controller, limit: Annotated[int, Query(ge=1, le=100)] = 50,
                  offset: Annotated[int, Query(ge=0)] = 0):
    return controller.list(limit, offset)


@router.get("/{session_id}", response_model=SessionResponse)
def get_session(session_id: str, controller: Controller):
    return controller.get(session_id)


@router.patch("/{session_id}", response_model=SessionResponse)
def update_session(session_id: str, body: SessionUpdate, controller: Controller):
    return controller.update(session_id, body)


@router.delete("/{session_id}", status_code=204)
def delete_session(session_id: str, controller: Controller):
    controller.delete(session_id)
    return Response(status_code=204)
