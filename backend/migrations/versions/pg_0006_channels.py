"""Channels are rows with ids. They replace the assistant's publish switch and allowed websites, pin a version, keep
their own instructions, own the response API's keys and receive push deliveries."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "pg_0006"
down_revision = "pg_0005"

KINDS = "kind IN ('web', 'api', 'slack', 'gmail')"


def upgrade() -> None:
    op.create_table(
        "channels",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("instructions", sa.Text(), server_default="", nullable=False),
        sa.Column("enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("version_pin", sa.Integer(), nullable=True),
        sa.Column("config", sa.JSON(), nullable=False),
        sa.Column("secret", sa.Text(), nullable=True),
        sa.Column("state", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.Column("org_id", sa.Text(), nullable=False),
        sa.CheckConstraint(KINDS, name="ck_channel_kind"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("org_id", "name", name="uq_channel_org_name"),
    )
    op.create_index(op.f("ix_channels_org_id"), "channels", ["org_id"], unique=False)
    op.execute("""
        INSERT INTO channels (id, org_id, kind, name, enabled, config, state, updated_at)
        SELECT md5(random()::text || clock_timestamp()::text || org_id || 'web'), org_id, 'web', 'Web chat', published,
               json_build_object('allowed_origins', allowed_origins), '{}'::json, updated_at
        FROM assistants
    """)
    op.execute("""
        INSERT INTO channels (id, org_id, kind, name, enabled, config, state, updated_at)
        SELECT md5(random()::text || clock_timestamp()::text || org_id || 'api'), org_id, 'api', 'API', published,
               '{}'::json, '{}'::json, updated_at
        FROM assistants
    """)
    op.drop_column("assistants", "published")
    op.drop_column("assistants", "allowed_origins")
    # `live` followed publication, which is what `latest` means. Recorded version numbers are untouched.
    op.execute("""
        UPDATE messages SET retrieval = jsonb_set(retrieval::jsonb, '{requested_target}', '"latest"')::json
        WHERE retrieval IS NOT NULL AND retrieval::jsonb ->> 'requested_target' = 'live'
    """)
    op.execute("""
        UPDATE evaluation_runs SET config = jsonb_set(config::jsonb, '{target}', '"latest"')::json
        WHERE config::jsonb ->> 'target' = 'live'
    """)

    # Keys answer only through their own API channel. Before this, an organization had one.
    op.add_column("api_keys", sa.Column("channel_id", sa.Text(), nullable=True))
    op.execute("""
        UPDATE api_keys k SET channel_id = c.id FROM channels c WHERE c.org_id = k.org_id AND c.kind = 'api'
    """)
    op.execute("DELETE FROM api_keys WHERE channel_id IS NULL")
    op.alter_column("api_keys", "channel_id", nullable=False)
    op.create_foreign_key("fk_api_keys_channel", "api_keys", "channels", ["channel_id"], ["id"], ondelete="CASCADE")
    op.create_index(op.f("ix_api_keys_channel_id"), "api_keys", ["channel_id"], unique=False)

    # Exchanges keep the kind of the door they came through, and the channel while it exists. Stored rows cannot tell
    # the response API from the hosted page, so every existing exchange is Web chat.
    op.add_column("visitor_exchanges", sa.Column("channel_kind", sa.Text(), server_default="web", nullable=False))
    op.alter_column("visitor_exchanges", "channel_kind", server_default=None)
    op.add_column("visitor_exchanges", sa.Column("channel_id", sa.Text(), nullable=True))
    op.add_column("visitor_exchanges", sa.Column("sender", sa.Text(), nullable=True))
    op.execute("""
        UPDATE visitor_exchanges e SET channel_id = c.id FROM channels c WHERE c.org_id = e.org_id AND c.kind = 'web'
    """)
    op.create_check_constraint("ck_visitor_exchange_channel", "visitor_exchanges", "channel_kind IN ('web', 'api', 'slack', 'gmail')")
    op.create_foreign_key("fk_visitor_exchanges_channel", "visitor_exchanges", "channels", ["channel_id"], ["id"],
                          ondelete="SET NULL")
    op.create_index("ix_visitor_exchanges_channel_activity", "visitor_exchanges", ["org_id", "channel_id", "created_at"])
    op.create_index(op.f("ix_visitor_exchanges_channel_id"), "visitor_exchanges", ["channel_id"], unique=False)

    op.create_table(
        "channel_deliveries",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("channel_id", sa.Text(), nullable=False),
        sa.Column("external_id", sa.Text(), nullable=False),
        sa.Column("thread_key", sa.Text(), nullable=False),
        sa.Column("sender", sa.Text(), nullable=False),
        sa.Column("reply", JSONB(), nullable=True),
        sa.Column("question", sa.Text(), nullable=True),
        sa.Column("exchange_id", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.Column("org_id", sa.Text(), nullable=False),
        sa.CheckConstraint("status IN ('queued', 'answering', 'sending', 'sent', 'failed')",
                           name="ck_channel_delivery_status"),
        sa.ForeignKeyConstraint(["channel_id"], ["channels.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["exchange_id"], ["visitor_exchanges.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("org_id", "channel_id", "external_id", name="uq_channel_delivery_external"),
    )
    op.create_index(op.f("ix_channel_deliveries_org_id"), "channel_deliveries", ["org_id"], unique=False)
    op.create_index("ix_channel_deliveries_org_thread", "channel_deliveries",
                    ["org_id", "channel_id", "thread_key", "created_at"], unique=False)
    op.create_index("ix_channel_deliveries_org_status", "channel_deliveries", ["org_id", "status"], unique=False)


def downgrade() -> None:
    op.drop_table("channel_deliveries")
    op.drop_index("ix_visitor_exchanges_channel_activity", table_name="visitor_exchanges")
    op.drop_index(op.f("ix_visitor_exchanges_channel_id"), table_name="visitor_exchanges")
    op.drop_constraint("fk_visitor_exchanges_channel", "visitor_exchanges", type_="foreignkey")
    op.drop_constraint("ck_visitor_exchange_channel", "visitor_exchanges", type_="check")
    op.drop_column("visitor_exchanges", "sender")
    op.drop_column("visitor_exchanges", "channel_id")
    op.drop_column("visitor_exchanges", "channel_kind")
    op.drop_index(op.f("ix_api_keys_channel_id"), table_name="api_keys")
    op.drop_constraint("fk_api_keys_channel", "api_keys", type_="foreignkey")
    op.drop_column("api_keys", "channel_id")
    op.execute("""
        UPDATE evaluation_runs SET config = jsonb_set(config::jsonb, '{target}', '"live"')::json
        WHERE config::jsonb ->> 'target' = 'latest'
    """)
    op.execute("""
        UPDATE messages SET retrieval = jsonb_set(retrieval::jsonb, '{requested_target}', '"live"')::json
        WHERE retrieval IS NOT NULL AND retrieval::jsonb ->> 'requested_target' = 'latest'
    """)
    op.add_column("assistants", sa.Column("published", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("assistants", sa.Column("allowed_origins", sa.JSON(), server_default="[]", nullable=False))
    op.execute("""
        UPDATE assistants a SET published = EXISTS (
            SELECT 1 FROM channels c WHERE c.org_id = a.org_id AND c.kind IN ('web', 'api') AND c.enabled)
    """)
    op.execute("""
        UPDATE assistants a SET allowed_origins = COALESCE(
            (SELECT c.config->'allowed_origins' FROM channels c WHERE c.org_id = a.org_id AND c.kind = 'web'
             ORDER BY c.updated_at, c.id LIMIT 1), '[]'::json)
    """)
    op.alter_column("assistants", "published", server_default=None)
    op.alter_column("assistants", "allowed_origins", server_default=None)
    op.drop_index(op.f("ix_channels_org_id"), table_name="channels")
    op.drop_table("channels")
