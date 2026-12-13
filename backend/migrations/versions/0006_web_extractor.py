"""Remember the requested single-page extractor across worker retries."""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    op.add_column("website_sources", sa.Column("extractor", sa.Text()))


def downgrade():
    op.drop_column("website_sources", "extractor")
