from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.controllers.openai_controller import OpenAIController
from app.dependencies import MemberAccess, ORG_PREFIX
from app.http_providers import ApiKeyDep, ConversationControllerDep, VisitorControllerDep
from app.routers.visitor_router import caller_of
from app.schemas.openai_api import ChatCompletionRequest, ResponseRequest

router = APIRouter(tags=["OpenAI compatible"])


def for_key(controller: VisitorControllerDep, access: ApiKeyDep):
    return OpenAIController.visitor(controller, access.org_id, access.channel_id, key_id=access.key_id)


def hosted(channel_id: str, request: Request, controller: VisitorControllerDep):
    return OpenAIController.visitor(controller, controller.browser_org(channel_id, "web"), channel_id, caller=caller_of(request))


def workspace(access: MemberAccess, controller: ConversationControllerDep):
    return OpenAIController.workspace(controller, access.org_id, access.user["id"])


def register(prefix: str, provider) -> None:
    @router.post(prefix + "/chat/completions")
    def completions(body: ChatCompletionRequest, response: Response, controller: Annotated[OpenAIController, Depends(provider)]):
        response.headers["Cache-Control"] = "no-store"
        return controller.run(body)

    @router.post(prefix + "/responses")
    def responses(body: ResponseRequest, response: Response, controller: Annotated[OpenAIController, Depends(provider)]):
        response.headers["Cache-Control"] = "no-store"
        return controller.run(body)


register("/v1", for_key)
register("/api/v1/public/channels/{channel_id}/openai/v1", hosted)
register(ORG_PREFIX + "/openai/v1", workspace)


@router.get("/v1/models")
def models(controller: Annotated[OpenAIController, Depends(for_key)]):
    return {"object": "list", "data": [{"id": "askbase", "object": "model", "created": 0, "owned_by": "askbase"}]}
