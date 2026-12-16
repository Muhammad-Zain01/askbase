"""Add the search mode. Existing drafts hold no keyword vectors, so they stay semantic until they are rebuilt."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0002"
down_revision = "pg_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("organization_settings", sa.Column("search_mode", sa.Text(), server_default="semantic", nullable=False))
    op.create_check_constraint("ck_organization_settings_search_mode", "organization_settings",
                               "search_mode IN ('semantic', 'hybrid')")


def downgrade() -> None:
    op.drop_constraint("ck_organization_settings_search_mode", "organization_settings")
    op.drop_column("organization_settings", "search_mode")
