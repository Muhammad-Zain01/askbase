"""Who created and revoked each API key, when it was last used, and which key asked each question. Existing keys keep
working: what happened before the upgrade is not known, so it stays empty."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0019"
down_revision = "pg_0018"
branch_labels = depends_on = None


def upgrade():
    for name in ("created_by", "revoked_by"):
        op.add_column("api_keys", sa.Column(name, sa.Text(), sa.ForeignKey("users.id", ondelete="SET NULL")))
    for name in ("last_used_at", "revoked_at"):
        op.add_column("api_keys", sa.Column(name, sa.Text()))
    op.add_column("visitor_exchanges", sa.Column("key_id", sa.Text()))


def downgrade():
    op.drop_column("visitor_exchanges", "key_id")
    # The previous release lists every row as a working key.
    op.execute("DELETE FROM api_keys WHERE revoked_at IS NOT NULL")
    for name in ("revoked_at", "last_used_at", "revoked_by", "created_by"):
        op.drop_column("api_keys", name)
