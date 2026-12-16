"""Add connections to document services such as Notion and Google Drive."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0003"
down_revision = "pg_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "document_connections",
        sa.Column("org_id", sa.Text(), nullable=False),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("encrypted_key", sa.Text(), nullable=False),
        sa.Column("account", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("tested_at", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"]),
        sa.PrimaryKeyConstraint("org_id", "provider"),
    )


def downgrade() -> None:
    op.drop_table("document_connections")
