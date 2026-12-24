"""Which of an app's tools visitors may use. None until an administrator allows one."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0015"
down_revision = "pg_0014"
branch_labels = depends_on = None


def upgrade():
    op.add_column("draft_connectors", sa.Column("visitor_tools", sa.JSON(), nullable=False, server_default="[]"))


def downgrade():
    if op.get_bind().scalar(sa.text("""
        SELECT 1 FROM draft_connectors WHERE kind='twenty'
        UNION ALL SELECT 1 FROM versions WHERE tools::jsonb @> '{"operations":[{"kind":"twenty"}]}' LIMIT 1
    """)):
        raise RuntimeError("App connections or versions that use them remain. Restore the pre-upgrade backup.")
    op.drop_column("draft_connectors", "visitor_tools")
