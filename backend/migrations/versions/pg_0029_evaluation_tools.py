"""Evaluations use the agent's own tools: a setting per tool, an expected tool per question, and a record of real changes.

Questions are kept. Reports lack what the new report shows, so they are deleted together with their jobs."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0029"
down_revision = "pg_0028"
branch_labels = depends_on = None

ACTIVE_JOBS = "Wait for the queued or running evaluation jobs to finish, or stop them, then update again. Nothing was changed."
EXPECTED_TOOLS = "Evaluation questions name an expected tool. Restore the backup from before this update instead."


def org_id():
    return sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False)


def text(name, *, nullable=False):
    return sa.Column(name, sa.Text(), nullable=nullable)


def upgrade():
    refuse_active_jobs()
    delete_reports()
    op.add_column("evaluation_questions", sa.Column("expected_tool", sa.JSON(), nullable=True))
    op.alter_column("evaluation_results", "reason", new_column_name="summary")
    op.add_column("evaluation_results", sa.Column("ask_again", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("evaluation_results", sa.Column("problems", sa.JSON(), server_default="[]", nullable=False))
    op.create_table(
        "evaluation_tools", org_id(), text("key"), text("mode"), text("reply", nullable=True),
        text("connection_hash", nullable=True), text("updated_at"),
        sa.PrimaryKeyConstraint("org_id", "key"),
        sa.CheckConstraint("mode IN ('real', 'works', 'fails', 'reply')", name="ck_evaluation_tool_mode"),
        sa.CheckConstraint("(mode = 'reply') = (reply IS NOT NULL)", name="ck_evaluation_tool_reply"))
    op.create_table(
        "evaluation_writes", org_id(), text("run_id"), text("question_id"), text("created_at"),
        sa.PrimaryKeyConstraint("run_id", "question_id"),
        sa.ForeignKeyConstraint(["run_id"], ["evaluation_runs.id"], ondelete="CASCADE"))
    op.create_index("ix_evaluation_writes_org_id", "evaluation_writes", ["org_id"])


def refuse_active_jobs():
    # Nothing can be queued between this check and the end of the update.
    op.execute("LOCK TABLE evaluation_jobs IN ACCESS EXCLUSIVE MODE")
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT FROM evaluation_jobs WHERE status IN ('queued', 'running'))")):
        raise RuntimeError(ACTIVE_JOBS)


def delete_reports():
    """Neither release can show the reports of the other."""
    op.execute("DELETE FROM evaluation_results")
    op.execute("DELETE FROM evaluation_runs")
    op.execute("DELETE FROM evaluation_jobs WHERE kind = 'evaluate'")


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT FROM evaluation_questions WHERE expected_tool::text <> 'null')")):
        raise RuntimeError(EXPECTED_TOOLS)
    refuse_active_jobs()
    delete_reports()
    op.drop_table("evaluation_writes")
    op.drop_table("evaluation_tools")
    op.drop_column("evaluation_results", "problems")
    op.drop_column("evaluation_results", "ask_again")
    op.alter_column("evaluation_results", "summary", new_column_name="reason")
    op.drop_column("evaluation_questions", "expected_tool")
