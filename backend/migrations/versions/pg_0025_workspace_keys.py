"""Keys for agents. A workspace key has permissions and an expiry date instead of a channel."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "pg_0025"
down_revision = "pg_0024"
branch_labels = depends_on = None


def upgrade():
    # Every present key is a channel key, and so is one that an earlier release still inserts.
    op.add_column("api_keys", sa.Column("kind", sa.Text(), nullable=False, server_default="channel"))
    op.add_column("api_keys", sa.Column("permissions", postgresql.JSONB()))
    op.add_column("api_keys", sa.Column("expires_at", sa.Text()))
    op.alter_column("api_keys", "channel_id", nullable=True)
    op.create_check_constraint(
        "ck_api_key_kind", "api_keys",
        "(kind = 'channel' AND channel_id IS NOT NULL AND permissions IS NULL AND expires_at IS NULL) OR "
        "(kind = 'workspace' AND channel_id IS NULL AND permissions IS NOT NULL AND expires_at IS NOT NULL)")


def downgrade():
    """Workspace keys are removed: the earlier schema cannot hold them, and nothing in it accepts them."""
    op.drop_constraint("ck_api_key_kind", "api_keys")
    op.execute("DELETE FROM api_keys WHERE kind = 'workspace'")
    op.alter_column("api_keys", "channel_id", nullable=False)
    for name in ("expires_at", "permissions", "kind"):
        op.drop_column("api_keys", name)
