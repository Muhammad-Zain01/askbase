from typing import Annotated

from fastapi import APIRouter, Header, Request
from fastapi.responses import StreamingResponse

from app.controllers.visitor_controller import VisitorController
from app.core.errors import ServiceError
from app.dependencies import state_dependency
from app.schemas.assistant import (
    PublicAssistant,
    VisitorAnswer,
    VisitorPresenceInput,
    VisitorQuestion,
)
from app.schemas.history import FeedbackInput

# What visitors reach, with no owner sign-in: the hosted page and the widget under /public, and the response endpoint
# for servers, which is authorized by an API key.
router = APIRouter(prefix="/api/v1", tags=["Visitors"])
Controller = Annotated[VisitorController, state_dependency("visitor_controller")]


def caller_of(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.get("/public/assistants/{org_id}", response_model=PublicAssistant)
def about_assistant(org_id: str, controller: Controller):
    return controller.about(org_id)


@router.post("/public/assistants/{org_id}/chat", response_class=StreamingResponse)
def chat(org_id: str, body: VisitorQuestion, request: Request, controller: Controller):
    return controller.answer(org_id, body, caller_of(request))


@router.post("/public/assistants/{org_id}/answers/{exchange_id}/presence", status_code=204)
def set_presence(org_id: str, exchange_id: str, body: VisitorPresenceInput, controller: Controller):
    controller.set_presence(org_id, exchange_id, body)


@router.post("/public/assistants/{org_id}/answers/{exchange_id}/feedback", status_code=204)
def rate(org_id: str, exchange_id: str, body: FeedbackInput, request: Request, controller: Controller):
    controller.rate(org_id, exchange_id, body, caller_of(request))


def bearer_key(authorization: str | None) -> str:
    scheme, _, key = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not key.strip():
        raise ServiceError(401, "Send your API key as: Authorization: Bearer <key>.")
    return key.strip()


@router.post("/responses", response_model=VisitorAnswer, response_model_exclude_defaults=True)
def respond(body: VisitorQuestion, controller: Controller, authorization: Annotated[str | None, Header()] = None):
    return controller.answer_for_key(bearer_key(authorization), body)


@router.post("/responses/{exchange_id}/feedback", status_code=204)
def rate_response(exchange_id: str, body: FeedbackInput, controller: Controller,
                  authorization: Annotated[str | None, Header()] = None):
    controller.rate_for_key(bearer_key(authorization), exchange_id, body)
