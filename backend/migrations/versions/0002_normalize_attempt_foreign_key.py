"""Normalize the legacy inline foreign key for SQLAlchemy reflection."""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # SQLite's old inline REFERENCES clause is enforced by SQLite, but its
    # ON DELETE clause is not reliably reflected by SQLAlchemy. Batch-copying
    # the child table writes a table-level constraint and preserves all rows.
    metadata = sa.MetaData()
    table = sa.Table("ingestion_attempts", metadata, autoload_with=op.get_bind())
    for constraint in table.foreign_key_constraints:
        constraint.ondelete = "CASCADE"
        for foreign_key in constraint.elements:
            foreign_key.ondelete = "CASCADE"
    with op.batch_alter_table("ingestion_attempts", recreate="always", copy_from=table):
        pass


def downgrade() -> None:
    # The normalized constraint has the same behavior as the legacy constraint.
    pass
