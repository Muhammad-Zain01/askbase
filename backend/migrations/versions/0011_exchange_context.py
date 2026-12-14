"""Resolve visitor history using explicit parent links without guessing old branches."""
import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"


def upgrade():
    op.add_column("visitor_exchanges", sa.Column("previous_exchange_id", sa.Text()))
    # SQLite cannot change PK nullability in place. Guard existing databases without
    # rebuilding referenced tables or triggering ON DELETE CASCADE on their children.
    for table in ("documents", "ingestion_attempts"):
        if next(c for c in sa.inspect(op.get_bind()).get_columns(table) if c["name"] == "id")["nullable"]:
            for action in ("INSERT", "UPDATE"):
                op.execute(f"""CREATE TRIGGER {table}_require_id_{action} BEFORE {action} ON {table}
                            WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'id is required'); END""")


def downgrade():
    for table in ("documents", "ingestion_attempts"):
        for action in ("INSERT", "UPDATE"):
            op.execute(f"DROP TRIGGER IF EXISTS {table}_require_id_{action}")
    op.drop_column("visitor_exchanges", "previous_exchange_id")
