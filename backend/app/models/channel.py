from sqlalchemy import JSON, Boolean, CheckConstraint, ForeignKey, Index, Integer, Text, UniqueConstraint, false
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class Channel(OrgOwned, Base):
    """One way visitors reach the assistant: one row per organization and kind. Its `enabled` flag is the switch;
    a channel serves only while it is enabled and the organization has a release."""

    __tablename__ = "channels"
    __table_args__ = (
        UniqueConstraint("org_id", "kind", name="uq_channel_org_kind"),
        CheckConstraint("kind IN ('web', 'api', 'slack')", name="ck_channel_kind"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(Boolean, server_default=false())
    # The release this channel serves. Null follows the latest release.
    release_pin: Mapped[int | None] = mapped_column(Integer)
    # web: {"allowed_origins": [...]}; api: {}.
    config: Mapped[dict] = mapped_column(JSON)
    # Encrypted JSON for kinds that hold credentials. Never returned.
    secret: Mapped[str | None] = mapped_column(Text)
    # {"last_error": ..., "last_ok_at": ...}
    state: Mapped[dict] = mapped_column(JSON)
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


class ChannelDelivery(OrgOwned, Base):
    """One message received on a push channel, from receipt to reply. The unique key is the dedupe: the provider's own
    event id, so a retried or concurrent delivery of the same message inserts once."""

    __tablename__ = "channel_deliveries"
    __table_args__ = (
        UniqueConstraint("org_id", "channel_kind", "external_id", name="uq_channel_delivery_external"),
        CheckConstraint("status IN ('queued', 'answering', 'sending', 'sent', 'failed')", name="ck_channel_delivery_status"),
        Index("ix_channel_deliveries_org_thread", "org_id", "channel_kind", "thread_key", "created_at"),
        Index("ix_channel_deliveries_org_status", "org_id", "status"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    channel_kind: Mapped[str] = mapped_column(Text)
    external_id: Mapped[str] = mapped_column(Text)
    # The provider's conversation: a Slack thread, or the direct-message channel.
    thread_key: Mapped[str] = mapped_column(Text)
    sender: Mapped[str] = mapped_column(Text)
    # The text to answer. Cleared once the exchange holds it.
    question: Mapped[str | None] = mapped_column(Text)
    exchange_id: Mapped[str | None] = mapped_column(Text, ForeignKey("visitor_exchanges.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(Text)
    # An application-owned sentence, never provider text.
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)
