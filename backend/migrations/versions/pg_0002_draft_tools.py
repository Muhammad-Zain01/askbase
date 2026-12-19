"""Add draft permissions and read-only connections without changing existing assignments."""
from alembic import op
import sqlalchemy as sa

revision = "pg_0002"
down_revision = "pg_0001"


def upgrade():
    op.add_column("tool_settings", sa.Column("draft_switches", sa.JSON(), server_default="{}", nullable=False))
    op.create_table(
        "draft_connectors",
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), primary_key=True),
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("encrypted_token", sa.Text()),
        sa.Column("encrypted_headers", sa.Text()),
        sa.Column("revision", sa.Text(), nullable=False),
        sa.Column("definitions", sa.JSON(), nullable=False),
        sa.Column("enabled", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("draft_connectors")
    op.drop_column("tool_settings", "draft_switches")
