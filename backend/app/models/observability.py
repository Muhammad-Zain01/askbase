from sqlalchemy import Boolean, ForeignKey, Text, false, true
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class LangfuseConnection(Base):
    """Where an organization's answers are traced. One per organization."""

    __tablename__ = "langfuse_connections"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    base_url: Mapped[str] = mapped_column(Text)
    public_key: Mapped[str] = mapped_column(Text)
    encrypted_secret: Mapped[str] = mapped_column(Text)
    # New on every save. Traces gathered under an older one are never sent.
    revision: Mapped[str] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(Boolean, server_default=true())
    include_content: Mapped[bool] = mapped_column(Boolean, server_default=false())
    project_name: Mapped[str] = mapped_column(Text)
    last_sent_at: Mapped[str | None] = mapped_column(Text)
    last_error: Mapped[str | None] = mapped_column(Text)
    last_error_at: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)
