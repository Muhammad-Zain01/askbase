"""The version a channel serves decides which of an app's tools its visitors get, so the separate choice goes."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0021"
down_revision = "pg_0020"
branch_labels = depends_on = None


def upgrade():
    op.drop_column("draft_connectors", "visitor_tools")


def downgrade():
    # Empty means no visitor may use a tool, which is where the older release started.
    op.add_column("draft_connectors", sa.Column("visitor_tools", sa.JSON(), nullable=False, server_default="[]"))
