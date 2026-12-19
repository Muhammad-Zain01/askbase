from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Assistant(Base):
    """The organization's one assistant: settings only. It owns no knowledge; it answers from the organization's
    versions, so it is created with the organization and never removed."""

    __tablename__ = "assistants"
    __table_args__ = (CheckConstraint("top_k >= 1 AND top_k <= 20"),
                      CheckConstraint("history_retention_days >= 1 AND history_retention_days <= 3650"))
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    instructions: Mapped[str] = mapped_column(Text)
    # Null answers with the organization's chat model.
    chat_model: Mapped[str | None] = mapped_column(Text)
    top_k: Mapped[int] = mapped_column(Integer)
    show_sources: Mapped[bool] = mapped_column(Boolean, default=True)
    # How long visitor questions and answers are kept before they are deleted.
    history_retention_days: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[str] = mapped_column(Text)
