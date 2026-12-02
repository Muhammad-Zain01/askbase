from contextlib import contextmanager
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ServiceError
from app.models.conversation import ChatSession, Message


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def as_dict(row):
    return {column.key: getattr(row, column.key) for column in row.__table__.columns}


class ConversationRepository:
    def __init__(self, sessions):
        self.sessions = sessions

    @contextmanager
    def write(self):
        with self.sessions.kw["bind"].connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as db, db.begin():
                yield db

    def require(self, db, session_id):
        row = db.get(ChatSession, session_id)
        if row is None:
            raise ServiceError(404, "Conversation session not found.")
        return row

    def create(self, title):
        with self.write() as db:
            row = ChatSession(id=str(uuid4()), title=title, created_at=now(), updated_at=now())
            db.add(row)
            return as_dict(row)

    def list(self, limit, offset):
        with self.sessions() as db:
            return [as_dict(row) for row in db.scalars(select(ChatSession).order_by(
                ChatSession.updated_at.desc(), ChatSession.id).limit(limit).offset(offset))]

    def get(self, session_id):
        with self.sessions() as db:
            return as_dict(self.require(db, session_id))

    def rename(self, session_id, title):
        with self.write() as db:
            row = self.require(db, session_id)
            row.title, row.updated_at = title, now()
            return as_dict(row)

    def delete(self, session_id):
        with self.write() as db:
            db.delete(self.require(db, session_id))

    def messages(self, session_id, limit=100, offset=0, recent=False):
        with self.sessions() as db:
            self.require(db, session_id)
            query = select(Message).where(Message.session_id == session_id)
            query = query.order_by(Message.position.desc() if recent else Message.position)
            rows = [as_dict(row) for row in db.scalars(query.limit(limit).offset(offset))]
            return list(reversed(rows)) if recent else rows

    def save_turn(self, session_id, question, answer, citations, retrieval=None):
        # The service serializes turns; commit both messages together after generation succeeds.
        with self.write() as db:
            row = self.require(db, session_id)
            position = db.scalar(select(func.max(Message.position)).where(Message.session_id == session_id)) or 0
            timestamp = now()
            for index, (role, content, sources) in enumerate([
                ("user", question, []), ("assistant", answer, citations)
            ], start=1):
                db.add(Message(id=str(uuid4()), session_id=session_id, position=position + index,
                               role=role, content=content, citations=sources, created_at=timestamp,
                               retrieval=retrieval if role == "assistant" else None))
            row.updated_at = timestamp
