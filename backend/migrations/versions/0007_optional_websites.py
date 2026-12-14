"""Make each scraper's website list optional and keep existing restrictions enabled."""

import json

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"


def convert_origins(convert):
    db = op.get_bind()
    rows = db.exec_driver_sql("SELECT org_id, provider, origins FROM tool_connections").all()
    for org_id, provider, origins in rows:
        db.exec_driver_sql(
            "UPDATE tool_connections SET origins = ? WHERE org_id = ? AND provider = ?",
            (convert(origins), org_id, provider),
        )


def upgrade():
    with op.batch_alter_table("tool_connections") as batch:
        batch.alter_column("origins", existing_type=sa.JSON(), type_=sa.Text())
        batch.add_column(sa.Column("restrict_websites", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.execute("UPDATE tool_connections SET restrict_websites = 1")
    convert_origins(lambda value: ",".join(json.loads(value)))


def downgrade():
    convert_origins(lambda value: json.dumps(value.split(",") if value else []))
    with op.batch_alter_table("tool_connections") as batch:
        batch.drop_column("restrict_websites")
        batch.alter_column("origins", existing_type=sa.Text(), type_=sa.JSON())
