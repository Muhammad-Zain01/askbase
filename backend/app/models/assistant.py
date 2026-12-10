from sqlalchemy import JSON, Boolean, CheckConstraint, ForeignKey, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class Assistant(Base):
    """The organization's one assistant: settings only. It owns no knowledge; it answers from the organization's
    releases, so it is created with the organization and never removed."""

    __tablename__ = "assistants"
    __table_args__ = (CheckConstraint("top_k >= 1 AND top_k <= 20"),
                      CheckConstraint("history_retention_days >= 1 AND history_retention_days <= 3650"))
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    instructions: Mapped[str] = mapped_column(Text)
    # Null answers with the organization's chat model.
    chat_model: Mapped[str | None] = mapped_column(Text)
    top_k: Mapped[int] = mapped_column(Integer)
    # Turns the hosted link, the widget and the response endpoint on or off.
    published: Mapped[bool] = mapped_column(Boolean)
    show_sources: Mapped[bool] = mapped_column(Boolean, default=True)
    # The website origins that may embed the widget.
    allowed_origins: Mapped[list] = mapped_column(JSON)
    # How long visitor questions and answers are kept before they are deleted.
    history_retention_days: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[str] = mapped_column(Text)


class ApiKey(OrgOwned, Base):
    """A key for the response endpoint. Only the digest is stored: the key itself is shown once, when created."""

    __tablename__ = "api_keys"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    # The first characters of the key, so a person can tell keys apart.
    prefix: Mapped[str] = mapped_column(Text)
    digest: Mapped[str] = mapped_column(Text, unique=True)
    created_at: Mapped[str] = mapped_column(Text)
