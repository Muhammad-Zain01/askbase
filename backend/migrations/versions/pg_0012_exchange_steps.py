"""The tool calls behind each visitor answer, in order. Answers saved earlier have none."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0012"
down_revision = "pg_0011"
branch_labels = depends_on = None


def upgrade():
    op.add_column("visitor_exchanges", sa.Column("steps", sa.JSON(), nullable=False, server_default="[]"))


def downgrade():
    op.drop_column("visitor_exchanges", "steps")
