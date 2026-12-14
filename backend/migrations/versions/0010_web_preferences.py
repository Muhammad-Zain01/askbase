"""Remember capability choices and request bounds per organization and provider."""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade():
    op.add_column("tool_connections", sa.Column("preferences", sa.JSON, nullable=False, server_default="{}"))


def downgrade():
    op.drop_column("tool_connections", "preferences")
