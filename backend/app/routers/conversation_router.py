from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.dependencies import ORG_PREFIX, MemberAccess, OrgId
from app.http_providers import ConversationControllerDep
from app.schemas.conversation import MessageResponse
from app.schemas.rag import ChatRequest

router = APIRouter(prefix=ORG_PREFIX, tags=["Conversations"])


@router.post("/chat", response_class=StreamingResponse)
def chat(access: MemberAccess, body: ChatRequest, controller: ConversationControllerDep):
    return controller.chat(access.org_id, access.user["id"], body)


@router.get("/sessions/{session_id}/messages", response_model=list[MessageResponse], response_model_exclude_unset=True)
def list_messages(org_id: OrgId, session_id: str, controller: ConversationControllerDep,
                  limit: Annotated[int, Query(ge=1, le=100)] = 100,
                  offset: Annotated[int, Query(ge=0)] = 0):
    return controller.messages(org_id, session_id, limit, offset)
