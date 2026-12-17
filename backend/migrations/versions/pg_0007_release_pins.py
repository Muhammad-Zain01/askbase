"""Channels pin a release; the live alias is gone and the `live` target is renamed `latest`."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0007"
down_revision = "pg_0006"


def upgrade() -> None:
    op.add_column("channels", sa.Column("release_pin", sa.Integer(), nullable=True))
    # Saved requested targets: `live` followed publication, which is what `latest` means. Recorded release
    # numbers are untouched. Evaluation configs save the resolved release, and are rewritten only if one says `live`.
    op.execute("""
        UPDATE messages SET retrieval = jsonb_set(retrieval::jsonb, '{requested_target}', '"latest"')::json
        WHERE retrieval IS NOT NULL AND retrieval::jsonb ->> 'requested_target' = 'live'
    """)
    op.execute("""
        UPDATE evaluation_runs SET config = jsonb_set(config::jsonb, '{target}', '"latest"')::json
        WHERE config::jsonb ->> 'target' = 'live'
    """)


def downgrade() -> None:
    op.execute("""
        UPDATE evaluation_runs SET config = jsonb_set(config::jsonb, '{target}', '"live"')::json
        WHERE config::jsonb ->> 'target' = 'latest'
    """)
    op.execute("""
        UPDATE messages SET retrieval = jsonb_set(retrieval::jsonb, '{requested_target}', '"live"')::json
        WHERE retrieval IS NOT NULL AND retrieval::jsonb ->> 'requested_target' = 'latest'
    """)
    op.drop_column("channels", "release_pin")
