"""Questions with good answers replace question sets, quotes and scores.

Pending and approved questions are kept with their ids. Reports hold scores that cannot become pass or fail, so they are
deleted together with their jobs."""
import sqlalchemy as sa
from alembic import op

revision = "pg_0028"
down_revision = "pg_0027"
branch_labels = depends_on = None

ACTIVE_JOBS = "Wait for the queued or running evaluation jobs to finish, or stop them, then update again. Nothing was changed."
QUESTIONS_EXIST = "Evaluation questions no longer belong to a document. Restore the backup from before this update instead."

RUN_STATES = "status IN ('queued', 'running', 'completed', 'failed')"


def owned(name, *columns):
    """A table of one organization's rows, each with its own id."""
    op.create_table(name, sa.Column("id", sa.Text(), primary_key=True),
                    sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False), *columns)
    op.create_index(f"ix_{name}_org_id", name, ["org_id"])


def text(name, *, nullable=False, **options):
    return sa.Column(name, sa.Text(), nullable=nullable, **options)


def number(name):
    return sa.Column(name, sa.Integer(), nullable=False)


def json(name, *, nullable=False):
    return sa.Column(name, sa.JSON(), nullable=nullable)


def upgrade():
    refuse_active_jobs()
    create_questions()
    copy_questions()
    link_conversations("evaluation_question_id", "promoted_case_id", "evaluation_questions")
    for table in ("evaluation_results", "evaluation_runs", "evaluation_jobs", "evaluation_cases", "evaluation_datasets"):
        op.drop_table(table)
    create_runs()
    keep_one_model()


def refuse_active_jobs():
    # Nothing can be queued between this check and the end of the update.
    op.execute("LOCK TABLE evaluation_jobs IN ACCESS EXCLUSIVE MODE")
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT FROM evaluation_jobs WHERE status IN ('queued', 'running'))")):
        raise RuntimeError(ACTIVE_JOBS)


def create_questions():
    owned("evaluation_questions",
          text("question"), text("expects"), text("good_answer", nullable=True), text("bad_answer", nullable=True),
          json("sources"), text("origin"), text("status"), text("created_at"),
          sa.CheckConstraint("expects IN ('answer', 'not_covered')", name="ck_evaluation_question_expects"),
          sa.CheckConstraint("origin IN ('generated', 'conversation', 'written', 'agent')", name="ck_evaluation_question_origin"),
          sa.CheckConstraint("status IN ('pending', 'approved')", name="ck_evaluation_question_status"),
          sa.CheckConstraint("status <> 'approved' OR expects <> 'answer' OR good_answer IS NOT NULL",
                             name="ck_evaluation_question_approved"))


def copy_questions():
    """Questions of one set share its date, so their order in the set becomes microseconds. A website page was saved under
    the name of its internal file, so its sources get its title or address."""
    op.execute("""
        INSERT INTO evaluation_questions (id, org_id, question, expects, good_answer, sources, origin, status, created_at)
        SELECT c.id, c.org_id, c.question,
               CASE WHEN c.kind = 'unanswerable' THEN 'not_covered' ELSE 'answer' END,
               CASE WHEN c.kind = 'unanswerable' THEN NULL ELSE c.reference_answer END,
               CASE WHEN c.kind = 'unanswerable' THEN '[]'::json ELSE COALESCE((
                 SELECT json_agg(json_build_object('filename', COALESCE(NULLIF(w.title, ''), w.url, d.source->>'filename'), 'page', quote->'page',
                                                   'quote', quote->>'text') ORDER BY place)
                 FROM json_array_elements(c.evidence) WITH ORDINALITY AS quotes(quote, place)), '[]'::json) END,
               CASE WHEN EXISTS (SELECT FROM visitor_exchanges x WHERE x.org_id = c.org_id AND x.promoted_case_id = c.id)
                      THEN 'conversation'
                    WHEN d.config->>'embedding_profile' IS NOT NULL THEN 'generated' ELSE 'written' END,
               c.review_status,
               to_char((d.created_at::timestamptz + c.position * interval '1 microsecond') AT TIME ZONE 'UTC',
                       'YYYY-MM-DD"T"HH24:MI:SS.US"+00:00"')
        FROM evaluation_cases c JOIN evaluation_datasets d ON d.id = c.dataset_id AND d.org_id = c.org_id
        LEFT JOIN website_pages w ON w.id = d.document_id AND w.org_id = d.org_id
        WHERE c.review_status IN ('pending', 'approved')
    """)


def link_conversations(column, previous, table):
    """Points each conversation at the kept question, or at nothing when the question is gone."""
    op.drop_constraint(f"visitor_exchanges_{previous}_fkey", "visitor_exchanges", type_="foreignkey")
    op.alter_column("visitor_exchanges", previous, new_column_name=column)
    op.execute(f"UPDATE visitor_exchanges SET {column} = NULL WHERE {column} IS NOT NULL"
               f" AND NOT EXISTS (SELECT FROM {table} t WHERE t.id = {column})")
    op.create_foreign_key(f"visitor_exchanges_{column}_fkey", "visitor_exchanges", table, [column], ["id"], ondelete="SET NULL")


def create_runs():
    owned("evaluation_runs", text("target"), text("status"), json("config"), json("questions"),
          text("draft_hash", nullable=True), text("created_at"),
          sa.CheckConstraint(RUN_STATES, name="ck_evaluation_run_status"))
    owned("evaluation_results",
          text("run_id"), text("question_id"), text("verdict"), text("reason"), text("cause", nullable=True), json("data"),
          sa.ForeignKeyConstraint(["run_id"], ["evaluation_runs.id"], ondelete="CASCADE"),
          sa.UniqueConstraint("run_id", "question_id"),
          sa.CheckConstraint("verdict IN ('passed', 'failed', 'not_graded')", name="ck_evaluation_result_verdict"),
          sa.CheckConstraint("cause IN ('answer', 'search', 'conflict', 'wrong', 'missing')", name="ck_evaluation_result_cause"))
    owned("evaluation_jobs",
          text("kind"), text("target_id", nullable=True), text("title"), text("status"), number("completed"), number("total"),
          number("attempts"), text("error", nullable=True), text("created_at"), text("finished_at", nullable=True),
          json("details", nullable=True),
          sa.CheckConstraint("kind IN ('generate', 'evaluate')", name="ck_evaluation_job_kind"),
          sa.CheckConstraint(RUN_STATES, name="ck_evaluation_job_status"))
    op.create_index("ix_evaluation_jobs_status", "evaluation_jobs", ["status"])


def keep_one_model():
    op.add_column("evaluation_settings", sa.Column("provider", sa.Text()))
    op.add_column("evaluation_settings", sa.Column("model", sa.Text()))
    op.execute("UPDATE evaluation_settings SET provider = values->>'judge_provider', model = values->>'judge_model'")
    op.alter_column("evaluation_settings", "provider", nullable=False)
    op.alter_column("evaluation_settings", "model", nullable=False)
    op.drop_column("evaluation_settings", "values")


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT FROM evaluation_questions)")):
        raise RuntimeError(QUESTIONS_EXIST)
    for table in ("evaluation_results", "evaluation_runs", "evaluation_jobs"):
        op.drop_table(table)
    restore_sets()
    link_conversations("promoted_case_id", "evaluation_question_id", "evaluation_cases")
    op.drop_table("evaluation_questions")
    restore_runs()
    restore_defaults()


def restore_sets():
    owned("evaluation_datasets", text("document_id"), text("name"), number("revision"), text("status"), json("source"),
          json("config"), text("created_at"))
    op.create_index("ix_evaluation_datasets_document_id", "evaluation_datasets", ["document_id"])
    owned("evaluation_cases", text("dataset_id"), text("question"), text("reference_answer"), json("evidence"), text("kind"),
          text("review_status"), sa.Column("position", sa.Integer(), server_default="0", nullable=False),
          sa.ForeignKeyConstraint(["dataset_id"], ["evaluation_datasets.id"], ondelete="CASCADE"))
    op.create_index("ix_evaluation_cases_dataset_id", "evaluation_cases", ["dataset_id"])


def restore_runs():
    owned("evaluation_runs", text("dataset_id"), text("document_id"), number("revision"), text("scope"), text("status"),
          json("config"), json("cases"), json("corpus"), json("summary"), text("created_at"),
          sa.ForeignKeyConstraint(["dataset_id"], ["evaluation_datasets.id"]))
    op.create_index("ix_evaluation_runs_document_id", "evaluation_runs", ["document_id"])
    owned("evaluation_results", text("run_id"), text("case_id"), text("status"), json("data"),
          sa.ForeignKeyConstraint(["run_id"], ["evaluation_runs.id"], ondelete="CASCADE"),
          sa.UniqueConstraint("run_id", "case_id"))
    op.create_index("ix_evaluation_results_run_id", "evaluation_results", ["run_id"])
    owned("evaluation_jobs", text("kind"), text("target_id"), text("status"), number("completed"), number("total"),
          number("attempts"), text("error", nullable=True), text("created_at"), text("finished_at", nullable=True))
    op.create_index("ix_evaluation_jobs_status", "evaluation_jobs", ["status"])


def restore_defaults():
    op.add_column("evaluation_settings", sa.Column("values", sa.JSON()))
    op.execute("""
        UPDATE evaluation_settings SET values = json_build_object(
          'generator_provider', provider, 'judge_provider', provider, 'generator_model', model, 'judge_model', model,
          'question_count', 25, 'timeout', 60, 'retries', 2, 'concurrency', 2,
          'metrics', json_build_array('context_precision', 'context_recall', 'faithfulness', 'factual_correctness'))
    """)
    op.alter_column("evaluation_settings", "values", nullable=False)
    op.drop_column("evaluation_settings", "provider")
    op.drop_column("evaluation_settings", "model")
