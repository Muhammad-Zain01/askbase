from typing import Annotated
from fastapi import APIRouter, Depends, Query
from app.controllers.conversation_controller import ConversationController
from app.dependencies import get_conversation_controller
from app.schemas.rag import ChatRequest, ChatResponse
from app.schemas.conversation import MessageResponse

router = APIRouter(prefix="/api", tags=["Conversations"])
Controller = Annotated[ConversationController, Depends(get_conversation_controller)]


@router.post("/chat", response_model=ChatResponse)
def chat(body: ChatRequest, controller: Controller):
    return controller.chat(body)


@router.get("/sessions/{session_id}/messages", response_model=list[MessageResponse])
def list_messages(session_id: str, controller: Controller,
                  limit: Annotated[int, Query(ge=1, le=100)] = 100,
                  offset: Annotated[int, Query(ge=0)] = 0):
    return controller.messages(session_id, limit, offset)
