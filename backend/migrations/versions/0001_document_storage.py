"""Create document storage or adopt the original prototype schema."""

from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

SCHEMA = """
PRAGMA user_version = 1;

CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
    chunk_count INTEGER NOT NULL DEFAULT 0 CHECK (chunk_count >= 0),
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (filename, content_hash)
);

CREATE TABLE IF NOT EXISTS ingestion_attempts (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
    status TEXT NOT NULL CHECK (status IN ('processing', 'succeeded', 'failed')),
    started_at TEXT NOT NULL,
    finished_at TEXT,
    error TEXT,
    UNIQUE (document_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_attempts_document
    ON ingestion_attempts(document_id, started_at);
"""


def upgrade() -> None:
    connection = op.get_bind()
    inspector = sa.inspect(connection)
    existing = set(inspector.get_table_names()) & {"documents", "ingestion_attempts"}
    if not existing:
        for statement in SCHEMA.split(";"):
            if statement.strip():
                connection.exec_driver_sql(statement)
        return
    if existing != {"documents", "ingestion_attempts"}:
        raise RuntimeError("Incomplete legacy schema. Restore or repair it before migrating.")

    # Compare the existing schema to a temporary reference database.
    # This validates adoption without rebuilding or losing existing records.
    reference = sa.create_engine("sqlite://")
    try:
        with reference.connect() as expected_connection:
            for statement in SCHEMA.split(";"):
                if statement.strip():
                    expected_connection.exec_driver_sql(statement)
            expected = sa.inspect(expected_connection)
            for table in ("documents", "ingestion_attempts"):
                for method in ("get_columns", "get_pk_constraint", "get_unique_constraints",
                               "get_check_constraints", "get_foreign_keys", "get_indexes"):
                    actual_value = getattr(inspector, method)(table)
                    expected_value = getattr(expected, method)(table)
                    # SQLAlchemy type instances compare by identity.
                    if method == "get_columns":
                        actual_value = [dict(item, type=str(item["type"])) for item in actual_value]
                        expected_value = [dict(item, type=str(item["type"])) for item in expected_value]
                    if actual_value != expected_value:
                        raise RuntimeError(f"Unexpected legacy schema for {table}: {method}")
    finally:
        reference.dispose()


def downgrade() -> None:
    op.drop_index("idx_attempts_document", table_name="ingestion_attempts")
    op.drop_table("ingestion_attempts")
    op.drop_table("documents")
