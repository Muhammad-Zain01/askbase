"""Answer an interrupted channel message once more, with a record of every change it already sent."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0016"
down_revision = "pg_0015"
branch_labels = depends_on = None


def upgrade():
    op.add_column("channel_deliveries", sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"))
    op.create_table(
        "tool_writes",
        sa.Column("delivery_id", sa.Text(), sa.ForeignKey("channel_deliveries.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("key", sa.Text(), primary_key=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.CheckConstraint("status IN ('started', 'done', 'failed')", name="ck_tool_write_status"),
    )
    op.create_index("ix_tool_writes_org_id", "tool_writes", ["org_id"])


def downgrade():
    op.drop_table("tool_writes")
    op.drop_column("channel_deliveries", "attempts")
