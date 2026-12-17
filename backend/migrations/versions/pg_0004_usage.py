"""Tenant-owned dispatch ledger. No inferred historical usage."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "pg_0004"
down_revision = "pg_0003"


def upgrade() -> None:
    op.create_table(
        "usage_coverage",
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("gap_at", sa.DateTime(timezone=True)),
    )
    op.execute("INSERT INTO usage_coverage (org_id, started_at) SELECT id, CURRENT_TIMESTAMP FROM organizations")
    op.create_table(
        "usage_attempts",
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("parent_id", sa.Uuid(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("operation", sa.Text(), nullable=False),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("model", sa.Text()),
        sa.Column("job_id", sa.Uuid()),
        sa.Column("run_id", sa.Uuid()),
        sa.Column("release", sa.Integer()),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("quantities", JSONB(), nullable=False),
        sa.Column("basis", sa.Text(), nullable=False),
        sa.Column("amount", sa.Numeric(38, 18)),
        sa.Column("currency", sa.Text()),
        sa.Column("source", sa.Text()),
        sa.Column("revision", sa.Text()),
        sa.Column("unit", sa.Text()),
        sa.Column("effective_from", sa.DateTime(timezone=True)),
        sa.Column("effective_to", sa.DateTime(timezone=True)),
        sa.CheckConstraint("amount IS NULL OR amount >= 0", name="ck_usage_nonnegative"),
        sa.CheckConstraint("status IN ('pending','completed','failed','cancelled','rejected','uncertain')",
                           name="ck_usage_status"),
        sa.CheckConstraint("basis IN ('incomplete','unpriced','free','estimated','reported')", name="ck_usage_basis"),
    )
    op.create_index("ix_usage_org_time", "usage_attempts", ["org_id", "started_at"])


def downgrade() -> None:
    op.drop_table("usage_attempts")
    op.drop_table("usage_coverage")
