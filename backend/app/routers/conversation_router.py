from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.controllers.conversation_controller import ConversationController
from app.dependencies import ORG_PREFIX, MemberAccess, OrgId, state_dependency
from app.schemas.conversation import MessageResponse
from app.schemas.rag import ChatRequest

router = APIRouter(prefix=ORG_PREFIX, tags=["Conversations"])
Controller = Annotated[ConversationController, state_dependency("conversation_controller")]


@router.post("/chat", response_class=StreamingResponse)
def chat(access: MemberAccess, body: ChatRequest, controller: Controller):
    return controller.chat(access.org_id, access.user["id"], body)


@router.get("/sessions/{session_id}/messages", response_model=list[MessageResponse], response_model_exclude_unset=True)
def list_messages(org_id: OrgId, session_id: str, controller: Controller,
                  limit: Annotated[int, Query(ge=1, le=100)] = 100,
                  offset: Annotated[int, Query(ge=0)] = 0):
    return controller.messages(org_id, session_id, limit, offset)
