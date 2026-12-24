"""Where an organization sends the traces of its answers. No organization is connected by the upgrade."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0018"
down_revision = "pg_0017"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "langfuse_connections",
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), primary_key=True),
        sa.Column("base_url", sa.Text(), nullable=False),
        sa.Column("public_key", sa.Text(), nullable=False),
        sa.Column("encrypted_secret", sa.Text(), nullable=False),
        sa.Column("revision", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("include_content", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("project_name", sa.Text(), nullable=False),
        sa.Column("last_sent_at", sa.Text()),
        sa.Column("last_error", sa.Text()),
        sa.Column("last_error_at", sa.Text()),
        sa.Column("updated_at", sa.Text(), nullable=False),
    )


def downgrade():
    op.drop_table("langfuse_connections")
