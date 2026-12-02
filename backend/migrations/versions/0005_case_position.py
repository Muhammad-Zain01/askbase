"""Give evaluation cases a stable position, so they keep the order they were added in."""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("evaluation_cases", sa.Column("position", sa.Integer(), nullable=False, server_default="0"))
    # Existing cases keep the order they were stored in (SQLite's rowid is the insertion order).
    op.execute("UPDATE evaluation_cases SET position = rowid")


def downgrade():
    with op.batch_alter_table("evaluation_cases") as batch:
        batch.drop_column("position")
