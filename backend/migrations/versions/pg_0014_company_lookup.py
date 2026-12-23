"""Company lookup is a web capability with its own provider. Off everywhere until an admin turns it on."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0014"
down_revision = "pg_0013"
branch_labels = depends_on = None


def upgrade():
    op.add_column("tool_settings", sa.Column("lookup_company", sa.Text(), nullable=True))


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT 1 FROM versions WHERE (tools::jsonb->'web') ? 'lookup_company' LIMIT 1")):
        raise RuntimeError("Versions with company lookup remain. Restore the pre-upgrade backup.")
    op.drop_column("tool_settings", "lookup_company")
