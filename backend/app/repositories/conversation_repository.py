from uuid import uuid4

from sqlalchemy import func, select

from app.core.errors import ServiceError
from app.models.conversation import ChatSession, Message
from app.repositories.base import OrgRepository, row, utc_now
from app.schemas.rag import PendingDelete


class ConversationRepository(OrgRepository):
    def require_session(self, db, org_id, session_id):
        return self.require(db, ChatSession, org_id, session_id, "Conversation session not found.")

    def create(self, org_id, title):
        with self.write() as db:
            now = utc_now()
            item = ChatSession(id=str(uuid4()), org_id=org_id, title=title, created_at=now, updated_at=now)
            db.add(item)
            return row(item)

    def list(self, org_id, limit, offset):
        with self.read() as db:
            return [row(item) for item in db.scalars(select(ChatSession).where(ChatSession.org_id == org_id).order_by(
                ChatSession.updated_at.desc(), ChatSession.id).limit(limit).offset(offset))]

    def get(self, org_id, session_id):
        with self.read() as db:
            return row(self.require_session(db, org_id, session_id))

    def rename(self, org_id, session_id, title):
        with self.write() as db:
            item = self.require_session(db, org_id, session_id)
            item.title, item.updated_at = title, utc_now()
            return row(item)

    def delete(self, org_id, session_id):
        with self.write() as db:
            db.delete(self.require_session(db, org_id, session_id))

    def messages(self, org_id, session_id, limit=100, offset=0, recent=False):
        with self.read() as db:
            self.require_session(db, org_id, session_id)
            query = select(Message).where(Message.org_id == org_id, Message.session_id == session_id)
            query = query.order_by(Message.position.desc() if recent else Message.position)
            rows = [row(item) for item in db.scalars(query.limit(limit).offset(offset))]
            return list(reversed(rows)) if recent else rows

    def claim_confirmation(self, org_id, user_id, message_id, action) -> PendingDelete:
        """Takes a waiting card for one click. The row lock lets only one caller see it waiting."""
        with self.write(org_id) as db:
            message, pending = self._confirmation(db, org_id, message_id)
            if pending.user_id != user_id:
                raise ServiceError(403, "Only the person who asked for this can confirm it.")
            if pending.status != "waiting":
                raise ServiceError(409, "This request was already answered.")
            if action == "delete" and pending.expires_at <= utc_now():
                raise ServiceError(409, "This request expired. Ask again to delete the record.")
            return self._answer(message, pending, "deleting" if action == "delete" else "cancelled")

    def finish_confirmation(self, org_id, message_id, status) -> PendingDelete:
        with self.write(org_id) as db:
            return self._answer(*self._confirmation(db, org_id, message_id), status)

    @staticmethod
    def _confirmation(db, org_id, message_id):
        message = db.scalar(select(Message).where(Message.org_id == org_id, Message.id == message_id).with_for_update())
        saved = message and message.retrieval and message.retrieval.get("confirmation")
        if not saved:
            raise ServiceError(404, "Request not found.")
        return message, PendingDelete.model_validate(saved)

    @staticmethod
    def _answer(message, pending, status) -> PendingDelete:
        pending = pending.model_copy(update={"status": status})
        message.retrieval = message.retrieval | {"confirmation": pending.model_dump()}
        return pending

    def session_for_reply(self, org_id: str, identifier: str) -> str:
        with self.read() as db:
            previous = self.find(db, Message, org_id, identifier)
            if not previous or previous.role != "assistant":
                raise ServiceError(400, "The previous response is unavailable.")
            return previous.session_id

    def save_turn(self, org_id, session_id, question, answer, citations, retrieval, *, new_session, reply_id=None):
        # The service serializes turns; commit both messages together after generation succeeds.
        with self.write(org_id) as db:
            if new_session:
                now = utc_now()
                item = ChatSession(id=session_id, org_id=org_id, title=question[:80], created_at=now, updated_at=now)
                db.add(item)
                db.flush()
            else:
                item = self.require_session(db, org_id, session_id)
            position = db.scalar(select(func.max(Message.position)).where(
                Message.org_id == org_id, Message.session_id == session_id)) or 0
            timestamp = utc_now()
            for index, (role, content, sources) in enumerate([
                ("user", question, []), ("assistant", answer, citations)
            ], start=1):
                message_id = reply_id if role == "assistant" and reply_id else str(uuid4())
                db.add(Message(id=message_id, org_id=org_id, session_id=session_id, position=position + index,
                               role=role, content=content, citations=sources, created_at=timestamp,
                               retrieval=retrieval if role == "assistant" else None))
            item.updated_at = timestamp
        return message_id
