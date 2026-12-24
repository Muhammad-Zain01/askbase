from hashlib import sha256
from uuid import uuid4

from app.agent_events.wire import saved_activity
from app.core.errors import ServiceError
from app.core.process_lock import ProcessLock

from app.repositories.base import utc_now
from app.repositories.conversation_repository import ConversationRepository
from app.core.target import Target
from app.schemas.rag import ChatMessage, ChatRequest, ChatResponse, Confirmation, PendingDelete
from app.services.agent_service import AgentService
from app.tools.monid import SOURCE


def public_replies(history) -> set[str]:
    """The saved replies that rest on public data alone. One without any source is public only while nothing private
    came before it, because it may repeat an earlier reply."""
    public, private = set(), set()
    clean = len(history) < 8  # Older messages were left out, and they may have been private.
    for row in history:
        if row["role"] != "assistant":
            continue
        passages = (row.get("retrieval") or {}).get("passages") or []
        outside = all(p.get("kind") == "web" or (p.get("kind") == "tool" and p.get("filename", "").startswith(SOURCE))
                      for p in passages)
        clean = clean and outside
        (public if outside and (passages or clean) else private).add(row["content"][:4000])
    return public - private


class ConversationService:
    def __init__(self, repository: ConversationRepository, agent: AgentService, lock_dir):
        self.repository = repository
        self.agent = agent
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
        visible = self.agent.tools.activity_visible(org_id)
        for row in rows:
            trace = row["retrieval"]
            if trace and "activity" in trace:
                if visible:
                    trace["activity"] = saved_activity(trace["activity"])
                else:
                    trace.pop("activity")
            if trace and trace.get("confirmation"):
                trace["confirmation"] = self.shown(PendingDelete.model_validate(trace["confirmation"]))
        return rows

    @staticmethod
    def shown(pending: PendingDelete) -> dict:
        late = pending.status == "waiting" and pending.expires_at <= utc_now()
        return Confirmation.model_validate(pending.model_dump() | ({"status": "expired"} if late else {})).model_dump()

    def confirm(self, org_id, user_id, message_id, action) -> dict:
        """One click on a delete card. Claiming it first means a second click, or one in another tab, finds it used."""
        pending = self.repository.claim_confirmation(org_id, user_id, message_id, action)
        if action == "delete":
            outcome = "failed"
            try:
                outcome = self.agent.tools.confirm_delete(pending, org_id)
            finally:
                pending = self.repository.finish_confirmation(org_id, message_id, outcome)
        return self.shown(pending)

    def prepare(self, org_id: str, user_id: str, request: ChatRequest, *,
                previous_id: str | None = None, reply_id: str | None = None, can_confirm: bool = False):
        if previous_id:
            session = self.repository.session_for_reply(org_id, previous_id)
            request = request.model_copy(update={"session_id": session})
        if request.session_id:
            self.repository.get(org_id, request.session_id)
        target = Target.parse(request.target)
        resolved = self.agent.versions.resolve(org_id, target)
        return lambda events: self.chat(org_id, user_id, request, target, resolved, events, previous_id, reply_id, can_confirm)

    def chat(self, org_id, user_id, request, target, resolved, events, previous_id=None, reply_id=None,
             can_confirm=False) -> ChatResponse:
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
            response = self.agent.chat(org_id, body, resolved, events=events,
                                     previous_urls=previous_urls[:10], user_id=user_id, can_confirm=can_confirm,
                                     public_replies=public_replies(history), conversation_id=session_id)
            events.check()
            response.retrieval.activity = events.activity
            response.retrieval.requested_target = str(target)
            response.retrieval.target = str(resolved)
            response.retrieval.status = response.status
            retrieval = response.retrieval.model_dump()
            if response.retrieval.confirmation:
                # The record's id and the tool's approval are kept here only.
                retrieval["confirmation"] = response.retrieval.confirmation.model_dump()
            message_id = self.repository.save_turn(org_id, session_id, request.question, response.answer,
                                      [citation.model_dump() for citation in response.citations],
                                      retrieval, new_session=not existing, reply_id=reply_id)
            return response.model_copy(update={"session_id": session_id, "message_id": message_id})
