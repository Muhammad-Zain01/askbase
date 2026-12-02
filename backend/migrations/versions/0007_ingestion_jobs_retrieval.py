"""Persist ingestion jobs and chat retrieval traces."""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("messages", sa.Column("retrieval", sa.JSON(none_as_null=True), nullable=True))
    op.create_table(
        "ingestion_jobs",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("target_id", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("stage", sa.Text()),
        sa.Column("completed", sa.Integer(), nullable=False),
        sa.Column("total", sa.Integer(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("error", sa.Text()),
        sa.Column("created_at", sa.Text(), nullable=False),
        sa.Column("finished_at", sa.Text()),
        sa.CheckConstraint("kind IN ('ingest_file', 'ingest_website')"),
        sa.CheckConstraint("status IN ('queued', 'running', 'completed', 'failed')"),
    )
    op.create_index("ix_ingestion_jobs_status", "ingestion_jobs", ["status"])
    op.create_index("uq_active_ingestion_job", "ingestion_jobs", ["kind", "target_id"], unique=True,
                    sqlite_where=sa.text("status IN ('queued', 'running')"))


def downgrade():
    op.drop_table("ingestion_jobs")
    op.drop_column("messages", "retrieval")
