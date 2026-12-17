from uuid import uuid4

from sqlalchemy import func, select

from app.core.errors import ServiceError
from app.models.conversation import ChatSession, Message
from app.repositories.base import OrgRepository, row, utc_now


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
