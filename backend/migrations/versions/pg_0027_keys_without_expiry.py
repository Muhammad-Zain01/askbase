"""A workspace key may have no expiry date. It then works until it is revoked."""
from alembic import op

revision = "pg_0027"
down_revision = "pg_0026"
branch_labels = depends_on = None

CHANNEL = "(kind = 'channel' AND channel_id IS NOT NULL AND permissions IS NULL AND expires_at IS NULL) OR "
WORKSPACE = "(kind = 'workspace' AND channel_id IS NULL AND permissions IS NOT NULL"


def upgrade():
    op.drop_constraint("ck_api_key_kind", "api_keys")
    op.create_check_constraint("ck_api_key_kind", "api_keys", f"{CHANNEL}{WORKSPACE})")


def downgrade():
    """The earlier schema needs a date, so a key without one gets the last date there is and keeps working."""
    op.drop_constraint("ck_api_key_kind", "api_keys")
    op.execute("UPDATE api_keys SET expires_at = '9999-12-31T00:00:00+00:00' WHERE kind = 'workspace' AND expires_at IS NULL")
    op.create_check_constraint("ck_api_key_kind", "api_keys", f"{CHANNEL}{WORKSPACE} AND expires_at IS NOT NULL)")
