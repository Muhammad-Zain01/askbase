"""Organization provider credentials, visitor source visibility and direct team access."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("assistants", sa.Column("show_sources", sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column("organization_settings", sa.Column("provider", sa.Text(), server_default="openrouter", nullable=False))
    op.add_column("memberships", sa.Column("is_founder", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.execute("""
        UPDATE memberships SET is_founder = 1
        WHERE rowid IN (
            SELECT (SELECT member.rowid FROM memberships AS member
                    WHERE member.org_id = organizations.id AND member.role = 'owner'
                    ORDER BY member.created_at, member.rowid LIMIT 1)
            FROM organizations
        )
    """)
    op.create_table(
        "provider_credentials",
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), primary_key=True),
        sa.Column("provider", sa.Text(), primary_key=True),
        sa.Column("encrypted_key", sa.Text(), nullable=False),
        sa.CheckConstraint("provider IN ('openrouter', 'openai')"),
    )
    op.drop_table("invitations")


def downgrade():
    from importlib import import_module
    initial = import_module("migrations.versions.0001_initial_schema")
    # Invitation data is removed on upgrade. Recreate the empty schema on downgrade.
    initial.create_invitations()
    op.drop_table("provider_credentials")
    op.drop_column("memberships", "is_founder")
    op.drop_column("organization_settings", "provider")
    op.drop_column("assistants", "show_sources")
