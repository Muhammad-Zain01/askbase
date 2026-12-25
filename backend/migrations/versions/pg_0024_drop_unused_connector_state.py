"""Drop tables and columns that no release has used: Supabase actions, connector previews and unused connector state."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0024"
down_revision = "pg_0023"
branch_labels = depends_on = None

COLUMNS = ("inventory", "legacy", "scope", "generation", "suspended", "gateway", "metadata_page")


def upgrade():
    # Only a database from before v0.1.0 can hold this data. It is never deleted unseen.
    if op.get_bind().scalar(sa.text("""
        select exists(select from supabase_actions) or exists(select from connector_previews)
        or exists(select from draft_connectors where kind = 'supabase'
                  or coalesce(gateway::text, 'null') <> 'null' or coalesce(metadata_page::text, 'null') <> 'null')
    """)):
        raise RuntimeError("This database still holds Supabase connections or connector previews from before v0.1.0. "
                           "Nothing was changed. Back up, remove them, then update again.")
    op.drop_table("supabase_actions")
    op.drop_table("connector_previews")
    for name in COLUMNS:
        op.drop_column("draft_connectors", name)


def downgrade():
    """The tables and columns come back empty, as every release had them."""
    for name in ("inventory", "legacy", "scope"):
        op.add_column("draft_connectors", sa.Column(name, sa.JSON(), nullable=False, server_default="{}"))
    op.add_column("draft_connectors", sa.Column("generation", sa.Text(), nullable=False, server_default="initial"))
    op.add_column("draft_connectors", sa.Column("suspended", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("draft_connectors", sa.Column("gateway", sa.JSON()))
    op.add_column("draft_connectors", sa.Column("metadata_page", sa.JSON()))
    op.create_table("connector_previews",
                    sa.Column("org_id", sa.Text, sa.ForeignKey("organizations.id"), primary_key=True),
                    sa.Column("id", sa.Text, primary_key=True),
                    sa.Column("actor", sa.Text, nullable=False),
                    sa.Column("encrypted", sa.Text, nullable=False),
                    sa.Column("expires", sa.Integer, nullable=False))
    op.create_table("supabase_actions",
                    sa.Column("org_id", sa.Text, sa.ForeignKey("organizations.id"), primary_key=True),
                    sa.Column("id", sa.Text, primary_key=True),
                    *(sa.Column(name, sa.Text, nullable=False) for name in ("branch", "message", "proof", "status")),
                    *(sa.Column(name, sa.Text) for name in ("approval", "encrypted", "receipt")),
                    sa.Column("context", sa.JSON, nullable=False),
                    sa.Column("expires", sa.Integer, nullable=False))
    op.create_index("ix_sb_expiry", "supabase_actions", ["org_id", "expires"])
    op.create_index("ix_sb_branch", "supabase_actions", ["org_id", "branch", "status"])
