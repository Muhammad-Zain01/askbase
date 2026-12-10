from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, JSON, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class ChatSession(OrgOwned, Base):
    __tablename__ = "chat_sessions"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    title: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)


class Message(OrgOwned, Base):
    __tablename__ = "messages"
    __table_args__ = (
        UniqueConstraint("session_id", "position"),
        CheckConstraint("role IN ('user', 'assistant')"),
        CheckConstraint("position > 0"),
        Index("idx_messages_session", "session_id", "position"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    session_id: Mapped[str] = mapped_column(Text, ForeignKey("chat_sessions.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text)
    citations: Mapped[list] = mapped_column(JSON)
    retrieval: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    created_at: Mapped[str] = mapped_column(Text)
