"""LangGraph's checkpoint tables, for the progress of a channel answer. They match langgraph-checkpoint-postgres 3.3.0,
whose own setup is never run: it builds indexes concurrently, which no migration transaction allows."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "pg_0017"
down_revision = "pg_0016"
branch_labels = depends_on = None

# The package's own migrations up to this one are already part of the tables below.
PACKAGE_VERSION = 9


def upgrade():
    def key(name, **options):
        return sa.Column(name, sa.Text(), primary_key=True, **options)

    op.create_table("checkpoint_migrations", sa.Column("v", sa.Integer(), primary_key=True, autoincrement=False))
    op.create_table(
        "checkpoints", key("thread_id"), key("checkpoint_ns", server_default=""), key("checkpoint_id"),
        sa.Column("parent_checkpoint_id", sa.Text()), sa.Column("type", sa.Text()),
        sa.Column("checkpoint", JSONB(), nullable=False), sa.Column("metadata", JSONB(), nullable=False, server_default="{}"))
    op.create_table(
        "checkpoint_blobs", key("thread_id"), key("checkpoint_ns", server_default=""), key("channel"), key("version"),
        sa.Column("type", sa.Text(), nullable=False), sa.Column("blob", sa.LargeBinary()))
    op.create_table(
        "checkpoint_writes", key("thread_id"), key("checkpoint_ns", server_default=""), key("checkpoint_id"), key("task_id"),
        sa.Column("idx", sa.Integer(), primary_key=True, autoincrement=False), sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("type", sa.Text()), sa.Column("blob", sa.LargeBinary(), nullable=False),
        sa.Column("task_path", sa.Text(), nullable=False, server_default=""))
    for table in ("checkpoints", "checkpoint_blobs", "checkpoint_writes"):
        op.create_index(f"{table}_thread_id_idx", table, ["thread_id"])
    op.execute(f"INSERT INTO checkpoint_migrations (v) SELECT generate_series(0, {PACKAGE_VERSION})")


def downgrade():
    for table in ("checkpoint_writes", "checkpoint_blobs", "checkpoints", "checkpoint_migrations"):
        op.drop_table(table)
