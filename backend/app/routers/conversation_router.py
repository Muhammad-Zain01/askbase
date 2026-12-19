from typing import Annotated

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import StreamingResponse

from app.dependencies import ORG_PREFIX, MemberAccess, OrgId
from app.http_providers import ConversationControllerDep, ConfigDep, ToolsDep
from app.core.origin_guard import review_proof
from app.schemas.supabase import Decision
from app.schemas.conversation import MessageResponse
from app.schemas.rag import ChatRequest

router = APIRouter(prefix=ORG_PREFIX, tags=["Conversations"])


@router.post("/chat", response_class=StreamingResponse)
def chat(request: Request, config: ConfigDep, access: MemberAccess, body: ChatRequest, controller: ConversationControllerDep):
    return controller.chat(access.org_id, access.user["id"], body, review_proof(request, config.public_url))


@router.get("/sessions/{session_id}/messages", response_model=list[MessageResponse], response_model_exclude_unset=True)
def list_messages(org_id: OrgId, session_id: str, controller: ConversationControllerDep,
                  limit: Annotated[int, Query(ge=1, le=100)] = 100,
                  offset: Annotated[int, Query(ge=0)] = 0):
    return controller.messages(org_id, session_id, limit, offset)


@router.post("/chat/actions/{identifier}")
def decide(access: MemberAccess, identifier: str, body: Decision, request: Request, response: Response,
           config: ConfigDep, tools: ToolsDep):
    response.headers["Cache-Control"] = "no-store"
    return tools.actions.handle(access.org_id, identifier, review_proof(request, config.public_url),
                                body, user=access.user["id"])
