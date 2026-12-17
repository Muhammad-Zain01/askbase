"""Channels replace the assistant's publish switch and allowed websites."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0006"
down_revision = "pg_0005"


def upgrade() -> None:
    op.create_table(
        "channels",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("config", sa.JSON(), nullable=False),
        sa.Column("secret", sa.Text(), nullable=True),
        sa.Column("state", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.Column("org_id", sa.Text(), nullable=False),
        sa.CheckConstraint("kind IN ('web', 'api', 'slack')", name="ck_channel_kind"),
        sa.ForeignKeyConstraint(["org_id"], ["organizations.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("org_id", "kind", name="uq_channel_org_kind"),
    )
    op.create_index(op.f("ix_channels_org_id"), "channels", ["org_id"], unique=False)
    op.execute("""
        INSERT INTO channels (id, org_id, kind, enabled, config, state, updated_at)
        SELECT md5(random()::text || clock_timestamp()::text || org_id || 'web'), org_id, 'web', published,
               json_build_object('allowed_origins', allowed_origins), '{}'::json, updated_at
        FROM assistants
    """)
    op.execute("""
        INSERT INTO channels (id, org_id, kind, enabled, config, state, updated_at)
        SELECT md5(random()::text || clock_timestamp()::text || org_id || 'api'), org_id, 'api', published,
               '{}'::json, '{}'::json, updated_at
        FROM assistants
    """)
    op.drop_column("assistants", "published")
    op.drop_column("assistants", "allowed_origins")


def downgrade() -> None:
    op.add_column("assistants", sa.Column("published", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("assistants", sa.Column("allowed_origins", sa.JSON(), server_default="[]", nullable=False))
    op.execute("""
        UPDATE assistants a SET published = EXISTS (
            SELECT 1 FROM channels c WHERE c.org_id = a.org_id AND c.kind IN ('web', 'api') AND c.enabled)
    """)
    op.execute("""
        UPDATE assistants a SET allowed_origins = COALESCE(
            (SELECT c.config->'allowed_origins' FROM channels c WHERE c.org_id = a.org_id AND c.kind = 'web'), '[]'::json)
    """)
    op.alter_column("assistants", "published", server_default=None)
    op.alter_column("assistants", "allowed_origins", server_default=None)
    op.drop_index(op.f("ix_channels_org_id"), table_name="channels")
    op.drop_table("channels")
