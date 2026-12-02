"""Persist website discovery results and the URLs planned for a crawl."""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("ingestion_jobs", recreate="always") as batch:
        batch.add_column(sa.Column("details", sa.JSON(none_as_null=True)))
        batch.create_check_constraint("ck_ingestion_jobs_kind", "kind IN ('ingest_file', 'ingest_website', 'discover_website')")
        batch.create_check_constraint("ck_ingestion_jobs_status", "status IN ('queued', 'running', 'completed', 'failed')")


def downgrade():
    op.execute("DELETE FROM ingestion_jobs WHERE kind = 'discover_website'")
    legacy_constraints = (
        sa.CheckConstraint("kind IN ('ingest_file', 'ingest_website')"),
        sa.CheckConstraint("status IN ('queued', 'running', 'completed', 'failed')"),
    )
    with op.batch_alter_table("ingestion_jobs", recreate="always", table_args=legacy_constraints) as batch:
        batch.drop_constraint("ck_ingestion_jobs_kind", type_="check")
        batch.drop_constraint("ck_ingestion_jobs_status", type_="check")
        batch.drop_column("details")
