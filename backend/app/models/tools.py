from sqlalchemy import JSON, Boolean, ForeignKey, Integer, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


WEB_FIELDS = ("scraper", "search_web", "search_news", "map_site", "crawl_site", "research_web")


class ToolSettings(Base):
    __tablename__ = "tool_settings"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    workspace_activity: Mapped[bool] = mapped_column(Boolean, default=True)
    visitor_activity: Mapped[bool] = mapped_column(Boolean, default=False)
    scraper: Mapped[str | None] = mapped_column(Text)
    search_web: Mapped[str | None] = mapped_column(Text)
    search_news: Mapped[str | None] = mapped_column(Text)
    map_site: Mapped[str | None] = mapped_column(Text)
    crawl_site: Mapped[str | None] = mapped_column(Text)
    research_web: Mapped[str | None] = mapped_column(Text)
    web_call_limit: Mapped[int] = mapped_column(Integer, server_default="3")

    def deactivate(self, provider):
        for field in WEB_FIELDS:
            if getattr(self, field) == provider:
                setattr(self, field, None)


class ToolConnection(Base):
    __tablename__ = "tool_connections"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text, primary_key=True)
    preferences: Mapped[dict] = mapped_column(JSON, server_default="{}")
    encrypted_key: Mapped[str] = mapped_column(Text)
    origins: Mapped[str] = mapped_column(Text)
    restrict_websites: Mapped[bool] = mapped_column(Boolean, server_default=false())
    tested_at: Mapped[str | None] = mapped_column(Text)
    verified: Mapped[bool] = mapped_column(Boolean, default=False)

    @property
    def websites(self) -> list[str]:
        return self.origins.split(",") if self.origins else []

    @property
    def credentials(self) -> tuple[str, list[str] | None]:
        return self.encrypted_key, self.websites if self.restrict_websites else None


class DocumentConnection(Base):
    """A tested key for a service that holds the team's documents. Rows exist only for keys that worked."""

    __tablename__ = "document_connections"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text, primary_key=True)
    encrypted_key: Mapped[str] = mapped_column(Text)
    # What the key belongs to, shown to admins: a workspace name or a service account address.
    account: Mapped[str] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(Boolean)
    tested_at: Mapped[str] = mapped_column(Text)
