"""Ephemeral browser confirmation state. Does not own business records."""
from alembic import op
import sqlalchemy as sa

revision = "pg_0008"
down_revision = "pg_0007"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "supabase_actions",
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), primary_key=True),
        sa.Column("id", sa.Text(), primary_key=True),
        *(sa.Column(name, sa.Text(), nullable=False) for name in ("branch", "message", "proof", "status")),
        *(sa.Column(name, sa.Text(), nullable=True) for name in ("approval", "encrypted", "receipt")),
        sa.Column("context", sa.JSON(), nullable=False),
        sa.Column("expires", sa.Integer(), nullable=False),
    )
    op.create_index("ix_sb_expiry", "supabase_actions", ["org_id", "expires"])
    op.create_index("ix_sb_branch", "supabase_actions", ["org_id", "branch", "status"])


def downgrade():
    if op.get_bind().scalar(sa.text("select exists(select from supabase_actions)")):
        raise RuntimeError("Reconcile Supabase requests and allow retention cleanup before downgrading.")
    op.drop_table("supabase_actions")
