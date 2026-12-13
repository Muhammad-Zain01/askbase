"""Organization-owned tool policy and encrypted provider connections."""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"


def organization():
    return sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), primary_key=True)


def upgrade():
    op.create_table(
        "tool_settings",
        organization(),
        sa.Column("workspace_activity", sa.Boolean(), nullable=False),
        sa.Column("visitor_activity", sa.Boolean(), nullable=False),
        sa.Column("scraper", sa.Text()),
    )
    op.create_table(
        "tool_connections",
        organization(),
        sa.Column("provider", sa.Text(), primary_key=True),
        sa.Column("encrypted_key", sa.Text(), nullable=False),
        sa.Column("origins", sa.JSON(), nullable=False),
        sa.Column("tested_at", sa.Text()),
        sa.Column("verified", sa.Boolean(), nullable=False),
    )


def downgrade():
    op.drop_table("tool_connections")
    op.drop_table("tool_settings")
