from sqlalchemy import JSON, Boolean, ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class ToolSettings(Base):
    __tablename__ = "tool_settings"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    workspace_activity: Mapped[bool] = mapped_column(Boolean, default=True)
    visitor_activity: Mapped[bool] = mapped_column(Boolean, default=False)
    scraper: Mapped[str | None] = mapped_column(Text)


class ToolConnection(Base):
    __tablename__ = "tool_connections"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text, primary_key=True)
    encrypted_key: Mapped[str] = mapped_column(Text)
    origins: Mapped[list[str]] = mapped_column(JSON)
    tested_at: Mapped[str | None] = mapped_column(Text)
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
