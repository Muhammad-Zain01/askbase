from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import StreamingResponse

from app.core.errors import ServiceError
from app.http_providers import ChannelControllerDep, VisitorControllerDep, ConfigDep, ToolsDep
from app.core.origin_guard import review_proof
from app.schemas.supabase import Decision
from app.schemas.assistant import (
    PublicAssistant,
    VisitorAnswer,
    VisitorPresenceInput,
    VisitorQuestion,
)
from app.schemas.history import FeedbackInput

# What visitors reach, with no owner sign-in: the hosted page and the widget under /public, addressed by their own
# channel id, and the response endpoint for servers, which is authorized by an API key and answers through its own channel.
router = APIRouter(prefix="/api/v1", tags=["Visitors"])


def browser_org(surface: Literal["channels", "widgets"], channel_id: str, controller: VisitorControllerDep) -> str:
    return controller.browser_org(channel_id, "widget" if surface == "widgets" else "web")


BrowserOrg = Annotated[str, Depends(browser_org)]


def caller_of(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.get("/public/{surface}/{channel_id}", response_model=PublicAssistant, response_model_exclude_none=True)
def about_assistant(org: BrowserOrg, channel_id: str, controller: VisitorControllerDep):
    return controller.about(org, channel_id)


@router.get("/public/widgets/{channel_id}/launcher")
def widget_launcher(channel_id: str, response: Response, controller: ChannelControllerDep):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Cache-Control"] = "no-store"
    return controller.widget_launcher(channel_id)


@router.post("/public/{surface}/{channel_id}/chat", response_class=StreamingResponse)
def chat(org: BrowserOrg, config: ConfigDep, channel_id: str, body: VisitorQuestion, request: Request, controller: VisitorControllerDep):
    return controller.answer(org, channel_id, body, caller_of(request), review_proof(request, config.public_url, public=True))


@router.post("/public/{surface}/{channel_id}/answers/{exchange_id}/presence", status_code=204)
def set_presence(org: BrowserOrg, channel_id: str, exchange_id: str, body: VisitorPresenceInput, controller: VisitorControllerDep):
    controller.set_presence(org, channel_id, exchange_id, body)


@router.post("/public/{surface}/{channel_id}/answers/{exchange_id}/feedback", status_code=204)
def rate(org: BrowserOrg, channel_id: str, exchange_id: str, body: FeedbackInput, request: Request, controller: VisitorControllerDep):
    controller.rate(org, channel_id, exchange_id, body, caller_of(request))


def bearer_key(authorization: str | None) -> str:
    scheme, _, key = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not key.strip():
        raise ServiceError(401, "Send your API key as: Authorization: Bearer <key>.")
    return key.strip()


@router.post("/responses", response_model=VisitorAnswer, response_model_exclude_defaults=True)
def respond(body: VisitorQuestion, controller: VisitorControllerDep, authorization: Annotated[str | None, Header()] = None):
    return controller.answer_for_key(bearer_key(authorization), body)


@router.post("/responses/{exchange_id}/feedback", status_code=204)
def rate_response(exchange_id: str, body: FeedbackInput, controller: VisitorControllerDep,
                  authorization: Annotated[str | None, Header()] = None):
    controller.rate_for_key(bearer_key(authorization), exchange_id, body)


@router.post("/public/{surface}/{channel_id}/chat/actions/{identifier}")
def decide(org: BrowserOrg, channel_id: str, identifier: str, body: Decision, request: Request, response: Response,
           config: ConfigDep, controller: VisitorControllerDep, tools: ToolsDep):
    response.headers["Cache-Control"] = "no-store"
    controller.limiter.hit("review:" + channel_id, caller_of(request))
    return tools.actions.handle(org, identifier, review_proof(request, config.public_url, public=True),
                                body, channel=channel_id)
