from threading import RLock

from app.repositories.conversation_repository import ConversationRepository
from app.repositories.vector_repository import Target
from app.schemas.rag import ChatMessage, ChatRequest, ChatResponse
from app.services.rag_service import RagService


class ConversationService:
    def __init__(self, repository: ConversationRepository, rag: RagService):
        self.repository = repository
        self.rag = rag
        # Bounded locks serialize chat/delete/rename in this single-worker application.
        self.locks = [RLock() for _ in range(64)]

    def lock(self, session_id):
        return self.locks[hash(session_id) % len(self.locks)]

    def create(self, org_id, title):
        return self.repository.create(org_id, title)

    def list(self, org_id, limit, offset):
        return self.repository.list(org_id, limit, offset)

    def get(self, org_id, session_id):
        return self.repository.get(org_id, session_id)

    def rename(self, org_id, session_id, title):
        with self.lock(session_id):
            return self.repository.rename(org_id, session_id, title)

    def delete(self, org_id, session_id):
        with self.lock(session_id):
            self.repository.delete(org_id, session_id)

    def messages(self, org_id, session_id, limit, offset):
        return self.repository.messages(org_id, session_id, limit, offset)

    def chat(self, org_id: str, request: ChatRequest) -> ChatResponse:
        target = Target.parse(request.target)
        session_id = request.session_id
        existing = session_id is not None
        if session_id is None:
            session_id = self.create(org_id, request.question[:80])["id"]
        with self.lock(session_id):
            history = self.repository.messages(org_id, session_id, limit=8, recent=True)
            # Existing sessions always use server-owned history. Clients may supply initial context for a new
            # session, but that context is not imported as messages.
            messages = [ChatMessage(role=row["role"], content=row["content"][:4000]) for row in history]
            body = request.model_copy(update={"history": messages if existing else request.history})
            response = self.rag.chat(org_id, body, target)
            self.repository.save_turn(org_id, session_id, request.question, response.answer,
                                      [citation.model_dump() for citation in response.citations],
                                      response.retrieval.model_dump() if response.retrieval else None)
            return response.model_copy(update={"session_id": session_id})
