"""Group linked visitor exchanges into conversations."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("visitor_exchanges", sa.Column("conversation_id", sa.Text(), nullable=True))
    # Older exchanges have no conversation identifier. Each starts its own conversation.
    op.execute("UPDATE visitor_exchanges SET conversation_id = id")
    # SQLite reflection omits unnamed checks when Alembic rebuilds a table.
    checks = (
        sa.CheckConstraint("status IN ('answered', 'conversation', 'no_answer')", name="ck_visitor_exchange_status"),
        sa.CheckConstraint("feedback IS NULL OR feedback IN ('up', 'down')", name="ck_visitor_exchange_feedback"),
    )
    with op.batch_alter_table("visitor_exchanges", table_args=checks) as batch:
        batch.alter_column("conversation_id", existing_type=sa.Text(), nullable=False)
        batch.create_index("ix_visitor_exchanges_org_conversation", ["org_id", "conversation_id", "created_at"])


def downgrade():
    with op.batch_alter_table("visitor_exchanges") as batch:
        batch.drop_index("ix_visitor_exchanges_org_conversation")
        batch.drop_column("conversation_id")
