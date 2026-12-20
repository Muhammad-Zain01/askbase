"""Optional Draft model guidance, independent of tool permissions and reviewed contracts."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0010"
down_revision = "pg_0009"
branch_labels = depends_on = None


def upgrade():
    for table in ("tool_settings", "draft_connectors"):
        op.add_column(table, sa.Column("instructions", sa.JSON(), nullable=False, server_default="{}"))


def downgrade():
    for table in ("draft_connectors", "tool_settings"):
        op.drop_column(table, "instructions")
