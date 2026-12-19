from hashlib import sha256
from uuid import uuid4

from app.agent_events.wire import saved_activity
from app.core.errors import ServiceError
from app.core.process_lock import ProcessLock

from app.repositories.conversation_repository import ConversationRepository
from app.core.target import Target
from app.schemas.rag import ChatMessage, ChatRequest, ChatResponse
from app.services.rag_service import RagService


class ConversationService:
    def __init__(self, repository: ConversationRepository, rag: RagService, lock_dir):
        self.repository = repository
        self.rag = rag
        self.lock_dir = lock_dir

    def lock(self, org_id, session_id):
        # Hash untrusted IDs and share the lock between processes using this data directory.
        key = sha256(f"{org_id}:{session_id}".encode()).hexdigest()
        return ProcessLock(self.lock_dir / key[:2] / key)

    def create(self, org_id, title):
        return self.repository.create(org_id, title)

    def list(self, org_id, limit, offset):
        return self.repository.list(org_id, limit, offset)

    def get(self, org_id, session_id):
        return self.repository.get(org_id, session_id)

    def rename(self, org_id, session_id, title):
        with self.lock(org_id, session_id):
            return self.repository.rename(org_id, session_id, title)

    def delete(self, org_id, session_id):
        with self.lock(org_id, session_id):
            self.repository.delete(org_id, session_id)

    def messages(self, org_id, session_id, limit, offset):
        rows = self.repository.messages(org_id, session_id, limit, offset)
        visible = self.rag.tools.activity_visible(org_id)
        for row in rows:
            trace = row["retrieval"]
            if trace and "activity" in trace:
                if visible:
                    trace["activity"] = saved_activity(trace["activity"])
                else:
                    trace.pop("activity")
        return rows

    def prepare(self, org_id: str, user_id: str, request: ChatRequest, *,
                previous_id: str | None = None, reply_id: str | None = None):
        if previous_id:
            session = self.repository.session_for_reply(org_id, previous_id)
            request = request.model_copy(update={"session_id": session})
        if request.session_id:
            self.repository.get(org_id, request.session_id)
        target = Target.parse(request.target)
        resolved = self.rag.versions.resolve(org_id, target)
        return lambda events: self.chat(org_id, user_id, request, target, resolved, events, previous_id, reply_id)

    def chat(self, org_id, user_id, request, target, resolved, events, previous_id=None, reply_id=None) -> ChatResponse:
        events.check()
        session_id = request.session_id
        existing = session_id is not None
        if session_id is None:
            session_id = str(uuid4())
        with self.lock(org_id, session_id):
            events.check()
            history = self.repository.messages(org_id, session_id, limit=8, recent=True) if existing else []
            if previous_id and (not history or history[-1]["id"] != previous_id):
                raise ServiceError(409, "Continue from the latest response in this session.")
            # Existing sessions always use server-owned history. Clients may supply initial context for a new
            # session, but that context is not imported as messages.
            messages = [ChatMessage(role=row["role"], content=row["content"][:4000]) for row in history]
            body = request.model_copy(update={"history": messages if existing else request.history})
            # Only server-saved draft results from this session can authorize a follow-up page read.
            previous_urls = []
            if target.kind == "draft":
                for row in reversed(history):
                    trace = row.get("retrieval")
                    if not trace or trace.get("target") != "draft":
                        continue
                    previous_urls = [p["source_url"] for p in trace["passages"]
                                     if p.get("kind") == "web" and p.get("sent_to_model") and p.get("source_url")]
                    if previous_urls:
                        break
            response = self.rag.chat(org_id, body, resolved, events=events,
                                     previous_urls=previous_urls[:10], user_id=user_id)
            events.check()
            response.retrieval.activity = events.activity
            response.retrieval.requested_target = str(target)
            response.retrieval.target = str(resolved)
            response.retrieval.status = response.status
            message_id = self.repository.save_turn(org_id, session_id, request.question, response.answer,
                                      [citation.model_dump() for citation in response.citations],
                                      response.retrieval.model_dump(), new_session=not existing, reply_id=reply_id)
            self.rag.tools.actions.activate(org_id, events, message_id)
            return response.model_copy(update={"session_id": session_id, "message_id": message_id})
