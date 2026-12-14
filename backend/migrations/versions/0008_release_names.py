"""Name releases and keep their numbers stable after manual deletion."""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade():
    op.add_column("releases", sa.Column("name", sa.Text(), nullable=True))
    op.add_column("organizations", sa.Column("last_release_number", sa.Integer(), nullable=False, server_default="0"))
    op.execute("""
        UPDATE organizations SET last_release_number = COALESCE(
            (SELECT MAX(number) FROM releases WHERE releases.org_id = organizations.id), 0
        )
    """)


def downgrade():
    op.drop_column("organizations", "last_release_number")
    op.drop_column("releases", "name")
