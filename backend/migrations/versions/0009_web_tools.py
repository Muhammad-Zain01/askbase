"""Assign verified providers independently. Preserve existing page-reader selections."""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"

FIELDS = ("search_web", "search_news", "map_site", "crawl_site", "research_web")


def upgrade():
    for field in FIELDS:
        op.add_column("tool_settings", sa.Column(field, sa.Text()))
    op.add_column("tool_settings", sa.Column("web_call_limit", sa.Integer(), nullable=False, server_default="3"))


def downgrade():
    for field in (*FIELDS, "web_call_limit"):
        op.drop_column("tool_settings", field)
