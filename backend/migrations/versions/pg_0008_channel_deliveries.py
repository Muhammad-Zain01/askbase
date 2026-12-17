"""Exchanges record their channel, and push channels keep one delivery per received message."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0008"
down_revision = "pg_0007"


def upgrade() -> None:
    # Stored rows cannot tell the response API from the hosted page, so every existing exchange is Web chat.
    op.add_column("visitor_exchanges", sa.Column("channel", sa.Text(), server_default="web", nullable=False))
    op.add_column("visitor_exchanges", sa.Column("sender", sa.Text(), nullable=True))
    op.create_check_constraint("ck_visitor_exchange_channel", "visitor_exchanges", "channel IN ('web', 'api', 'slack')")
    op.create_table(
        "channel_deliveries",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("channel_kind", sa.Text(), nullable=False),
        sa.Column("external_id", sa.Text(), nullable=False),
        sa.Column("thread_key", sa.Text(), nullable=False),
        sa.Column("sender", sa.Text(), nullable=False),
        sa.Column("question", sa.Text(), nullable=True),
        sa.Column("exchange_id", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.Column("org_id", sa.Text(), nullable=False),
        sa.CheckConstraint("status IN ('queued', 'answering', 'sending', 'sent', 'failed')",
                           name="ck_channel_delivery_status"),
        sa.ForeignKeyConstraint(["exchange_id"], ["visitor_exchanges.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("org_id", "channel_kind", "external_id", name="uq_channel_delivery_external"),
    )
    op.create_index(op.f("ix_channel_deliveries_org_id"), "channel_deliveries", ["org_id"], unique=False)
    op.create_index("ix_channel_deliveries_org_thread", "channel_deliveries",
                    ["org_id", "channel_kind", "thread_key", "created_at"], unique=False)
    op.create_index("ix_channel_deliveries_org_status", "channel_deliveries", ["org_id", "status"], unique=False)


def downgrade() -> None:
    op.drop_table("channel_deliveries")
    op.drop_constraint("ck_visitor_exchange_channel", "visitor_exchanges", type_="check")
    op.drop_column("visitor_exchanges", "sender")
    op.drop_column("visitor_exchanges", "channel")
