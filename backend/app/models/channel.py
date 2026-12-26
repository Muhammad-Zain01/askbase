from sqlalchemy import JSON, Boolean, CheckConstraint, ForeignKey, Index, Integer, Text, UniqueConstraint, false
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class Channel(OrgOwned, Base):
    """One way visitors reach the assistant. An organization has any number of channels of any kind. Its `enabled` flag
    is the switch; a channel serves only while it is enabled and the organization has a version."""

    __tablename__ = "channels"
    __table_args__ = (
        UniqueConstraint("org_id", "name", name="uq_channel_org_name"),
        CheckConstraint("kind IN ('web', 'widget', 'api', 'slack', 'gmail', 'telegram', 'vapi', 'whatsapp')", name="ck_channel_kind"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    # What the organization calls it. Never copied into usage records: it is a customer label.
    name: Mapped[str] = mapped_column(Text)
    # Appended after the version's own instructions for answers through this channel only.
    instructions: Mapped[str] = mapped_column(Text, server_default="")
    enabled: Mapped[bool] = mapped_column(Boolean, server_default=false())
    # The version this channel serves. Null follows the latest version.
    version_pin: Mapped[int | None] = mapped_column(Integer)
    # The old embed address belongs to this widget, independent of the original hosted channel.
    legacy_embed_id: Mapped[str | None] = mapped_column(Text, unique=True)
    config: Mapped[dict] = mapped_column(JSON)
    # Encrypted JSON for kinds that hold credentials. Never returned.
    secret: Mapped[str | None] = mapped_column(Text)
    # {"last_error": ..., "last_ok_at": ...}, and for a polled channel the cursor its adapter reads.
    state: Mapped[dict] = mapped_column(JSON)
    updated_at: Mapped[str] = mapped_column(Text)


class ApiKey(OrgOwned, Base):
    """A key for one API or Vapi channel, or a workspace key an owner made for an agent. Only the digest is stored: the
    key itself is shown once, when created. Removing the channel removes its keys."""

    __tablename__ = "api_keys"
    __table_args__ = (
        CheckConstraint(
            "(kind = 'channel' AND channel_id IS NOT NULL AND permissions IS NULL AND expires_at IS NULL) OR "
            "(kind = 'workspace' AND channel_id IS NULL AND permissions IS NOT NULL AND expires_at IS NOT NULL)",
            name="ck_api_key_kind"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text, server_default="channel")
    channel_id: Mapped[str | None] = mapped_column(Text, ForeignKey("channels.id", ondelete="CASCADE"), index=True)
    # What a workspace key may do and until when. A channel key has neither.
    permissions: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))
    expires_at: Mapped[str | None] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    # The first characters of the key, so a person can tell keys apart.
    prefix: Mapped[str] = mapped_column(Text)
    # Revoking replaces it, so no lookup can find a revoked key again.
    digest: Mapped[str] = mapped_column(Text, unique=True)
    created_at: Mapped[str] = mapped_column(Text)
    # Empty for keys made before these were recorded.
    created_by: Mapped[str | None] = mapped_column(Text, ForeignKey("users.id", ondelete="SET NULL"))
    # Written at most once every few minutes, so it is a little behind.
    last_used_at: Mapped[str | None] = mapped_column(Text)
    revoked_at: Mapped[str | None] = mapped_column(Text)
    revoked_by: Mapped[str | None] = mapped_column(Text, ForeignKey("users.id", ondelete="SET NULL"))


class KeyAction(OrgOwned, Base):
    """One change an agent made with a workspace key, or tried to. The row is written before the change."""

    __tablename__ = "key_actions"
    __table_args__ = (
        CheckConstraint("status IN ('started', 'done', 'failed')", name="ck_key_action_status"),
        Index("ix_key_actions_org_key_created", "org_id", "key_id", "created_at"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    key_id: Mapped[str] = mapped_column(Text, ForeignKey("api_keys.id", ondelete="CASCADE"))
    tool: Mapped[str] = mapped_column(Text)
    # What was changed, such as a source or a channel, and never a text that was written.
    target: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    finished_at: Mapped[str | None] = mapped_column(Text)


class ChannelDelivery(OrgOwned, Base):
    """One message received on a push channel, from receipt to reply. The unique key is the dedupe: the provider's own
    event id, so a retried or concurrent delivery of the same message inserts once."""

    __tablename__ = "channel_deliveries"
    __table_args__ = (
        UniqueConstraint("org_id", "channel_id", "external_id", name="uq_channel_delivery_external"),
        CheckConstraint("status IN ('queued', 'answering', 'sending', 'sent', 'failed')", name="ck_channel_delivery_status"),
        Index("ix_channel_deliveries_org_thread", "org_id", "channel_id", "thread_key", "created_at"),
        Index("ix_channel_deliveries_org_status", "org_id", "status"),
        Index("ix_channel_deliveries_org_exchange", "org_id", "exchange_id"),
        Index("ix_channel_deliveries_message_ids", "message_ids", postgresql_using="gin",
              postgresql_ops={"message_ids": "jsonb_path_ops"}),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    # Removing the channel removes its deliveries, so a queued or answering message is never sent after it.
    channel_id: Mapped[str] = mapped_column(Text, ForeignKey("channels.id", ondelete="CASCADE"))
    external_id: Mapped[str] = mapped_column(Text)
    # The provider's conversation: a Slack thread, or the direct-message channel.
    thread_key: Mapped[str] = mapped_column(Text)
    sender: Mapped[str] = mapped_column(Text)
    # What the reply needs besides the thread, for a channel that answers by email: {to, subject, message_id,
    # references}. Deleted with the delivery.
    reply: Mapped[dict | None] = mapped_column(JSONB)
    # The text to answer. Cleared once the exchange holds it.
    question: Mapped[str | None] = mapped_column(Text)
    exchange_id: Mapped[str | None] = mapped_column(Text, ForeignKey("visitor_exchanges.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(Text)
    # How often a worker started to answer it. A crash allows one more attempt.
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    # The provider's ids of the reply, when it reports later whether it arrived.
    message_ids: Mapped[list | None] = mapped_column(JSONB)
    # An application-owned sentence, never provider text.
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)


class ToolWrite(OrgOwned, Base):
    """One change a tool sent while answering a channel message, saved before it left. `started` without an end means
    nobody knows whether the service made it. The key is a digest: no argument is kept here."""

    __tablename__ = "tool_writes"
    __table_args__ = (CheckConstraint("status IN ('started', 'done', 'failed')", name="ck_tool_write_status"),)
    delivery_id: Mapped[str] = mapped_column(Text, ForeignKey("channel_deliveries.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    status: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)
