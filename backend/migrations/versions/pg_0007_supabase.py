"""Add isolated Supabase state without modifying existing connector definitions."""
from alembic import op
import sqlalchemy as sa

revision = "pg_0007"
down_revision = "pg_0006"
branch_labels = depends_on = None


def upgrade():
    op.add_column("draft_connectors", sa.Column("gateway", sa.JSON(), nullable=True))
    op.add_column("draft_connectors", sa.Column("metadata_page", sa.JSON(), nullable=True))


def downgrade():
    if op.get_bind().scalar(sa.text("""
        select exists(select from draft_connectors where kind='supabase')
        or exists(select from versions where tools::jsonb @> '{"operations":[{"kind":"supabase"}]}'::jsonb)
    """)):
        raise RuntimeError("Supabase definitions remain. Disable execution and keep the current schema.")
    op.drop_column("draft_connectors", "metadata_page")
    op.drop_column("draft_connectors", "gateway")
