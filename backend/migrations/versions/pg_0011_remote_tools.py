"""Split discovered sources from reviewed tools. Frozen versions keep their original keys."""
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "pg_0011"
down_revision = "pg_0010"
branch_labels = depends_on = None


def upgrade():
    for key in ("inventory", "legacy", "scope"):
        op.add_column("draft_connectors", sa.Column(key, sa.JSON(), nullable=False, server_default="{}"))
    op.add_column("draft_connectors", sa.Column("generation", sa.Text(), nullable=False, server_default="initial"))
    op.add_column("draft_connectors", sa.Column("suspended", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table("connector_previews",
                    sa.Column("org_id", sa.Text, sa.ForeignKey("organizations.id"), primary_key=True),
                    sa.Column("id", sa.Text, primary_key=True),
                    sa.Column("actor", sa.Text, nullable=False),
                    sa.Column("encrypted", sa.Text, nullable=False),
                    sa.Column("expires", sa.Integer, nullable=False))
    db = op.get_bind()
    rows = sa.Table("draft_connectors", sa.MetaData(), autoload_with=db)
    for org in db.execute(sa.text("select id from organizations")).scalars():
        for row in db.execute(sa.select(rows).where(rows.c.org_id == org, rows.c.kind != "supabase")).mappings():
            inventory = row["definitions"]
            keys = {name: uuid4().hex for name in inventory}
            tools = {keys[name]: dict(value, source=name, upstream=value, review=uuid4().hex,
                                     generation="initial", legacy=True) for name, value in inventory.items()}
            db.execute(rows.update().where(rows.c.org_id == org, rows.c.id == row["id"]).values(
                legacy=keys, inventory=inventory, definitions=tools,
                enabled=[keys[k] for k in row["enabled"] if k in keys],
                changed=[keys[k] for k in row["changed"] if k in keys],
                instructions={keys[k]: v for k, v in row["instructions"].items() if k in keys}))


def downgrade():
    db = op.get_bind()
    rows = sa.Table("draft_connectors", sa.MetaData(), autoload_with=db)
    for org in db.execute(sa.text("select id from organizations")).scalars():
        for row in db.execute(sa.select(rows).where(rows.c.org_id == org, rows.c.kind != "supabase")).mappings():
            keys = {v: k for k, v in row["legacy"].items()}
            if (row["generation"] != "initial" or row["suspended"] or keys.keys() != row["definitions"].keys()
                    or set(keys.values()) != row["inventory"].keys()
                    or any(not v.get("legacy") or v["upstream"] != row["inventory"][keys[k]]
                           or v.get("request", {}).get("method", "GET") != "GET"
                           for k, v in row["definitions"].items())):
                raise RuntimeError("Cannot downgrade while reviewed remote definitions remain.")
            db.execute(rows.update().where(rows.c.org_id == org, rows.c.id == row["id"]).values(
                definitions=row["inventory"], enabled=[keys[k] for k in row["enabled"]],
                changed=[keys[k] for k in row["changed"]],
                instructions={keys[k]: v for k, v in row["instructions"].items()}))
    op.drop_table("connector_previews")
    for key in ("inventory", "legacy", "scope", "generation", "suspended"):
        op.drop_column("draft_connectors", key)
