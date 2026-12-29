from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, Integer, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class VisitorExchange(OrgOwned, Base):
    """One question a visitor asked and the answer they got, with the version that answered it. These rows are what
    the review screen reads; they are kept for the organization's retention period and then deleted."""

    __tablename__ = "visitor_exchanges"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'answered', 'conversation', 'no_answer')", name="ck_visitor_exchange_status"),
        CheckConstraint("channel_kind IN ('web', 'widget', 'api', 'slack', 'gmail', 'telegram', 'vapi', 'whatsapp')", name="ck_visitor_exchange_channel"),
        CheckConstraint("feedback IS NULL OR feedback IN ('up', 'down')", name="ck_visitor_exchange_feedback"),
        Index("ix_visitor_exchanges_channel_activity", "org_id", "channel_id", "created_at"),
        Index("ix_visitor_exchanges_thread", "org_id", "channel_id", "thread_key", "created_at",
              postgresql_where=text("thread_key IS NOT NULL")),
        Index("ix_visitor_exchanges_org_created", "org_id", "created_at"),
        Index("ix_visitor_exchanges_org_conversation", "org_id", "conversation_id", "created_at"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    previous_exchange_id: Mapped[str | None] = mapped_column(Text)
    conversation_id: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer)
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    # Where the answer came from: document, file, page and passage of each citation, without the passage text.
    # `step` is the position in `steps` of the call that found it.
    sources: Mapped[list] = mapped_column(JSON)
    # The tool calls behind the answer, in order: name, status, count, time, what the assistant was given (`response`)
    # and what a service that refused said (`reply`). Never arguments. Only signed-in members read them.
    steps: Mapped[list] = mapped_column(JSON, server_default="[]")
    feedback: Mapped[str | None] = mapped_column(Text)
    # The evaluation question made from this exchange. Deleting that question makes the exchange available again.
    evaluation_question_id: Mapped[str | None] = mapped_column(
        Text, ForeignKey("evaluation_questions.id", ondelete="SET NULL"))
    # The door the question came through, kept after the channel is removed, and the channel while it exists.
    channel_kind: Mapped[str] = mapped_column(Text)
    channel_id: Mapped[str | None] = mapped_column(Text, ForeignKey("channels.id", ondelete="SET NULL"), index=True)
    # The API key that asked, kept after the key is gone. It names a key and grants nothing.
    key_id: Mapped[str | None] = mapped_column(Text)
    # The phone call this belongs to, as Vapi names it. Matched only together with the channel.
    thread_key: Mapped[str | None] = mapped_column(Text)
    # The provider's sender id for push channels. Deleted with the row.
    sender: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
