"""Vapi is a channel kind, and an exchange can carry the call it belongs to. No row changes."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0020"
down_revision = "pg_0019"
branch_labels = depends_on = None


def kinds(*added):
    values = ", ".join(f"'{kind}'" for kind in ("web", "widget", "api", "slack", "gmail", "telegram", *added))
    for table, column, check in (("channels", "kind", "ck_channel_kind"),
                                 ("visitor_exchanges", "channel_kind", "ck_visitor_exchange_channel")):
        op.drop_constraint(check, table, type_="check")
        op.create_check_constraint(check, table, f"{column} IN ({values})")


def upgrade():
    kinds("vapi")
    op.add_column("visitor_exchanges", sa.Column("thread_key", sa.Text()))
    op.create_index("ix_visitor_exchanges_thread", "visitor_exchanges", ["org_id", "channel_id", "thread_key", "created_at"],
                    postgresql_where=sa.text("thread_key IS NOT NULL"))


def downgrade():
    if op.get_bind().scalar(sa.text("""
        SELECT 1 FROM channels WHERE kind='vapi'
        UNION ALL SELECT 1 FROM visitor_exchanges WHERE channel_kind='vapi' LIMIT 1
    """)):
        raise RuntimeError("Vapi channels or conversations remain. Restore the pre-upgrade backup.")
    op.drop_index("ix_visitor_exchanges_thread", "visitor_exchanges")
    op.drop_column("visitor_exchanges", "thread_key")
    kinds()
