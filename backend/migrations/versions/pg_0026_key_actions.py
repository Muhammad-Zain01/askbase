"""What agents changed: one row for each change, written before it is made."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0026"
down_revision = "pg_0025"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "key_actions",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("key_id", sa.Text(), sa.ForeignKey("api_keys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tool", sa.Text(), nullable=False),
        sa.Column("target", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.Text(), nullable=False),
        sa.Column("finished_at", sa.Text()),
        sa.CheckConstraint("status IN ('started', 'done', 'failed')", name="ck_key_action_status"),
    )
    op.create_index("ix_key_actions_org_id", "key_actions", ["org_id"])
    op.create_index("ix_key_actions_org_key_created", "key_actions", ["org_id", "key_id", "created_at"])


def downgrade():
    op.drop_table("key_actions")
