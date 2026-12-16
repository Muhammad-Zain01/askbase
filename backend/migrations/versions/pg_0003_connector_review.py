"""Remember changed MCP operation names until review of the current revision."""
from alembic import op
import sqlalchemy as sa

revision = "pg_0003"
down_revision = "pg_0002"


def upgrade() -> None:
    op.add_column("draft_connectors", sa.Column("changed", sa.JSON(), nullable=False, server_default="[]"))


def downgrade() -> None:
    # Keep the operations disabled even if an older application cannot show the reason.
    op.drop_column("draft_connectors", "changed")
