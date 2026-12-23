from sqlalchemy import JSON, Boolean, ForeignKey, Index, Integer, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


WEB_FIELDS = ("scraper", "search_web", "search_news", "map_site", "crawl_site", "research_web", "lookup_company")


def with_instruction(current: dict | None, name: str, text: str) -> dict:
    updated = dict(current or {})
    if text:
        updated[name] = text
    else:
        updated.pop(name, None)
    return updated


class ToolSettings(Base):
    __tablename__ = "tool_settings"
    instructions: Mapped[dict] = mapped_column(JSON, server_default="{}")
    draft_switches: Mapped[dict] = mapped_column(JSON, server_default="{}")
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    workspace_activity: Mapped[bool] = mapped_column(Boolean, default=True)
    visitor_activity: Mapped[bool] = mapped_column(Boolean, default=False)
    scraper: Mapped[str | None] = mapped_column(Text)
    search_web: Mapped[str | None] = mapped_column(Text)
    search_news: Mapped[str | None] = mapped_column(Text)
    map_site: Mapped[str | None] = mapped_column(Text)
    crawl_site: Mapped[str | None] = mapped_column(Text)
    research_web: Mapped[str | None] = mapped_column(Text)
    lookup_company: Mapped[str | None] = mapped_column(Text)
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


class DraftConnector(Base):
    __tablename__ = "draft_connectors"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    url: Mapped[str] = mapped_column(Text)
    encrypted_token: Mapped[str | None] = mapped_column(Text)
    # A JSON object of header name to value, encrypted. The names alone are part of the definition.
    encrypted_headers: Mapped[str | None] = mapped_column(Text)
    revision: Mapped[str] = mapped_column(Text)
    instructions: Mapped[dict] = mapped_column(JSON, server_default="{}")
    inventory: Mapped[dict] = mapped_column(JSON, server_default="{}")
    legacy: Mapped[dict] = mapped_column(JSON, server_default="{}")
    scope: Mapped[dict] = mapped_column(JSON, server_default="{}")
    generation: Mapped[str] = mapped_column(Text, server_default="initial")
    suspended: Mapped[bool] = mapped_column(Boolean, server_default=false())
    definitions: Mapped[dict] = mapped_column(JSON)
    enabled: Mapped[list] = mapped_column(JSON)
    gateway: Mapped[dict | None] = mapped_column(JSON)
    metadata_page: Mapped[dict | None] = mapped_column(JSON, deferred=True)
    changed: Mapped[list[str]] = mapped_column(JSON, server_default="[]")
    # An app's operations an administrator opened to visitors. It applies at once, to every version that has them.
    visitor_tools: Mapped[list[str]] = mapped_column(JSON, server_default="[]", default=list)


class SupabaseAction(Base):
    __tablename__ = "supabase_actions"
    __table_args__ = (Index("ix_sb_expiry", "org_id", "expires"), Index("ix_sb_branch", "org_id", "branch", "status"))
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    branch: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text)
    proof: Mapped[str] = mapped_column(Text)
    approval: Mapped[str | None] = mapped_column(Text)
    encrypted: Mapped[str | None] = mapped_column(Text)
    context: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(Text)
    expires: Mapped[int] = mapped_column(Integer)
    receipt: Mapped[str | None] = mapped_column(Text)


class ConnectorPreview(Base):
    __tablename__ = "connector_previews"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    actor: Mapped[str] = mapped_column(Text)
    encrypted: Mapped[str] = mapped_column(Text)
    expires: Mapped[int] = mapped_column(Integer)
