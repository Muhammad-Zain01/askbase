"""Persist conversations and runtime settings."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("chat_sessions",
        sa.Column("id", sa.Text(), primary_key=True, nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("created_at", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.Text(), nullable=False))
    op.create_table("messages",
        sa.Column("id", sa.Text(), primary_key=True, nullable=False),
        sa.Column("session_id", sa.Text(), sa.ForeignKey("chat_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("citations", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.Text(), nullable=False),
        sa.UniqueConstraint("session_id", "position"),
        sa.CheckConstraint("role IN ('user', 'assistant')"),
        sa.CheckConstraint("position > 0"))
    op.create_index("idx_messages_session", "messages", ["session_id", "position"])
    op.create_table("app_settings",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("chat_model", sa.Text(), nullable=True),
        sa.Column("chunk_size", sa.Integer(), nullable=False),
        sa.Column("chunk_overlap", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.Text(), nullable=False),
        sa.CheckConstraint("id = 1"),
        sa.CheckConstraint("chunk_size >= 200 AND chunk_size <= 8000"),
        sa.CheckConstraint("chunk_overlap >= 0 AND chunk_overlap < chunk_size"))


def downgrade():
    op.drop_table("app_settings")
    op.drop_table("messages")
    op.drop_table("chat_sessions")
