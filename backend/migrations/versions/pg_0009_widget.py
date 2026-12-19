"""Split each combined browser channel, preserving public addresses and reviewed audiences."""
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "pg_0009"
down_revision = "pg_0008"
branch_labels = depends_on = None

channels = sa.table("channels", *(sa.column(key) for key in (
    "org_id", "id", "kind", "name", "instructions", "enabled", "version_pin", "updated_at", "legacy_embed_id")),
    sa.column("config", sa.JSON), sa.column("state", sa.JSON))
connectors = sa.table("draft_connectors", sa.column("org_id"), sa.column("id"), sa.column("kind"),
                      sa.column("definitions", sa.JSON), sa.column("gateway", sa.JSON))


def kinds(include_widget):
    values = "'web', 'api', 'slack', 'gmail'" + (", 'widget'" if include_widget else "")
    for table, column, check in (("channels", "kind", "ck_channel_kind"),
                                 ("visitor_exchanges", "channel_kind", "ck_visitor_exchange_channel")):
        op.drop_constraint(check, table, type_="check")
        op.create_check_constraint(check, table, f"{column} IN ({values})")


def upgrade():
    kinds(True)
    # No FK. The old snippet must keep working even if the owner deletes the standalone page.
    op.add_column("channels", sa.Column("legacy_embed_id", sa.Text(), nullable=True))
    op.create_unique_constraint("uq_channel_legacy_embed", "channels", ["legacy_embed_id"])
    db = op.get_bind()
    for org in db.scalars(sa.select(channels.c.org_id).where(channels.c.kind == "web").distinct()).all():
        owned = channels.c.org_id == org
        names = set(db.scalars(sa.select(channels.c.name).where(owned)))
        aliases = {}
        for web in db.execute(channels.select().where(owned, channels.c.kind == "web")).mappings().all():
            index = 1
            while True:
                suffix = " · Widget" + (f" {index}" if index > 1 else "")
                name = web["name"][:80 - len(suffix)] + suffix
                if name not in names:
                    break
                index += 1
            names.add(name)
            widget = uuid4().hex
            aliases[web["id"]] = widget
            db.execute(channels.insert().values(
                org_id=org, id=widget, legacy_embed_id=web["id"], kind="widget", name=name,
                instructions=web["instructions"], enabled=web["enabled"], version_pin=web["version_pin"],
                updated_at=web["updated_at"], state={}, config=dict(web["config"], welcome="", autofocus=True)))
            db.execute(channels.update().where(owned, channels.c.id == web["id"]).values(config={"title": ""}))

        # Frozen definitions stay byte-for-byte unchanged. Only the exact review that authorized
        # the old combined channel can use this mapping. Every new review gets a fresh identifier.
        scope = connectors.c.org_id == org
        for row in db.execute(connectors.select().where(scope, connectors.c.kind == "supabase")).mappings().all():
            grants = {}
            for definition in row["definitions"].values():
                spec = definition["spec"]
                widgets = [aliases[c] for c in spec["channels"] if c in aliases]
                if widgets and spec["public_review"]:
                    grants[definition["review"]] = widgets
            if grants:
                db.execute(connectors.update().where(scope, connectors.c.id == row["id"]).values(
                    gateway=dict(row["gateway"], widget_grants=grants)))


def downgrade():
    db = op.get_bind()
    # Refuse a lossy merge, including silently enabling an embed for a new standalone page.
    conflict = db.exec_driver_sql("""
        SELECT 1 FROM (SELECT * FROM channels WHERE kind='web') h
        FULL JOIN (SELECT * FROM channels WHERE kind='widget') w
          ON w.org_id=h.org_id AND w.legacy_embed_id=h.id
        WHERE w.id IS NULL OR h.id IS NULL OR h.enabled <> w.enabled
          OR h.instructions <> w.instructions OR h.version_pin IS DISTINCT FROM w.version_pin
          OR (h.config::jsonb - 'title') <> '{}'::jsonb
          OR (w.config::jsonb - 'welcome' - 'autofocus' - 'allowed_origins') <> '{}'::jsonb
          OR h.config->>'title' <> '' OR w.config->>'welcome' <> '' OR w.config->>'autofocus' <> 'true'
        UNION ALL SELECT 1 FROM visitor_exchanges WHERE channel_kind='widget'
        UNION ALL SELECT 1 FROM draft_connectors d, json_each(d.definitions) op
          WHERE d.kind='supabase' AND json_array_length(op.value->'spec'->'channels') > 0
        LIMIT 1
    """).first()
    if conflict:
        raise RuntimeError("Independent browser channels or grants remain. Restore the pre-upgrade backup.")
    db.exec_driver_sql("""
        UPDATE channels h SET config=json_build_object('allowed_origins', w.config->'allowed_origins')
        FROM channels w WHERE w.org_id=h.org_id AND h.kind='web' AND w.legacy_embed_id=h.id
    """)
    db.execute(channels.delete().where(channels.c.kind == "widget"))
    op.drop_column("channels", "legacy_embed_id")
    kinds(False)
