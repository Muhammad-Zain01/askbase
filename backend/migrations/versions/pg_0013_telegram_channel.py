"""Telegram is a channel kind. No row changes."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0013"
down_revision = "pg_0012"
branch_labels = depends_on = None


def kinds(*added):
    values = ", ".join(f"'{kind}'" for kind in ("web", "widget", "api", "slack", "gmail", *added))
    for table, column, check in (("channels", "kind", "ck_channel_kind"),
                                 ("visitor_exchanges", "channel_kind", "ck_visitor_exchange_channel")):
        op.drop_constraint(check, table, type_="check")
        op.create_check_constraint(check, table, f"{column} IN ({values})")


def upgrade():
    kinds("telegram")


def downgrade():
    if op.get_bind().scalar(sa.text("""
        SELECT 1 FROM channels WHERE kind='telegram'
        UNION ALL SELECT 1 FROM visitor_exchanges WHERE channel_kind='telegram' LIMIT 1
    """)):
        raise RuntimeError("Telegram channels or conversations remain. Restore the pre-upgrade backup.")
    kinds()
