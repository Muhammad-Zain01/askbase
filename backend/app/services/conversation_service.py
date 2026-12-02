from threading import RLock

from app.schemas.rag import ChatMessage, ChatRequest, ChatResponse
from app.repositories.conversation_repository import ConversationRepository
from app.services.rag_service import RagService


class ConversationService:
    def __init__(self, repository: ConversationRepository, rag: RagService):
        self.repository = repository
        self.rag = rag
        # Bounded locks serialize chat/delete/rename in this single-worker application.
        self.locks = [RLock() for _ in range(64)]

    def lock(self, session_id):
        return self.locks[hash(session_id) % len(self.locks)]

    def create(self, title):
        return self.repository.create(title)

    def list(self, limit, offset):
        return self.repository.list(limit, offset)

    def get(self, session_id):
        return self.repository.get(session_id)

    def rename(self, session_id, title):
        with self.lock(session_id):
            return self.repository.rename(session_id, title)

    def delete(self, session_id):
        with self.lock(session_id):
            self.repository.delete(session_id)

    def messages(self, session_id, limit, offset):
        return self.repository.messages(session_id, limit, offset)

    def chat(self, request: ChatRequest) -> ChatResponse:
        session_id = request.session_id
        existing = session_id is not None
        if session_id is None:
            session_id = self.create(request.question[:80])["id"]
        with self.lock(session_id):
            history = self.repository.messages(session_id, limit=8, recent=True)
            # Existing sessions always use server-owned history. Legacy clients may
            # supply initial context, but that context is not imported as messages.
            messages = [ChatMessage(role=row["role"], content=row["content"][:4000]) for row in history]
            body = request.model_copy(update={"history": messages if existing else request.history})
            response = self.rag.chat(body)
            self.repository.save_turn(session_id, request.question, response.answer,
                                      [citation.model_dump() for citation in response.citations],
                                      response.retrieval.model_dump() if response.retrieval else None)
            return response.model_copy(update={"session_id": session_id})
