from sqlalchemy import JSON, CheckConstraint, ForeignKey, Integer, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned

STATES = "status IN ('queued', 'running', 'completed', 'failed')"


class EvaluationQuestion(OrgOwned, Base):
    """A question and what a person expects from the assistant. Only approved ones run."""

    __tablename__ = "evaluation_questions"
    __table_args__ = (
        CheckConstraint("expects IN ('answer', 'not_covered')", name="ck_evaluation_question_expects"),
        CheckConstraint("origin IN ('generated', 'conversation', 'written', 'agent')", name="ck_evaluation_question_origin"),
        CheckConstraint("status IN ('pending', 'approved')", name="ck_evaluation_question_status"),
        CheckConstraint("status <> 'approved' OR expects <> 'answer' OR good_answer IS NOT NULL",
                        name="ck_evaluation_question_approved"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    question: Mapped[str] = mapped_column(Text)
    expects: Mapped[str] = mapped_column(Text)
    good_answer: Mapped[str | None] = mapped_column(Text)
    bad_answer: Mapped[str | None] = mapped_column(Text)
    # A copy of where the good answer comes from (file, page, quote), so deleting the document breaks nothing.
    sources: Mapped[list] = mapped_column(JSON)
    origin: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)


class EvaluationRun(OrgOwned, Base):
    __tablename__ = "evaluation_runs"
    __table_args__ = (CheckConstraint(STATES, name="ck_evaluation_run_status"),)
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    # The knowledge that is tested: "draft" or a version such as "v3".
    target: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    # The judge, the answer settings and the conditions of the run, so a report stays explainable.
    config: Mapped[dict] = mapped_column(JSON)
    # The questions as they were approved when the run was made.
    questions: Mapped[list] = mapped_column(JSON)
    # What the Draft held when the run began. Null for a version, which never changes, and before the run begins.
    draft_hash: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)


class EvaluationResult(OrgOwned, Base):
    __tablename__ = "evaluation_results"
    __table_args__ = (
        UniqueConstraint("run_id", "question_id"),
        CheckConstraint("verdict IN ('passed', 'failed', 'not_graded')", name="ck_evaluation_result_verdict"),
        CheckConstraint("cause IN ('answer', 'search', 'conflict', 'wrong', 'missing')", name="ck_evaluation_result_cause"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("evaluation_runs.id", ondelete="CASCADE"))
    question_id: Mapped[str] = mapped_column(Text)
    verdict: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(Text)
    cause: Mapped[str | None] = mapped_column(Text)
    # The answer, its citations, the passages the assistant was given and the time it took. Empty when it gave no answer.
    data: Mapped[dict] = mapped_column(JSON)


class EvaluationJob(OrgOwned, Base):
    __tablename__ = "evaluation_jobs"
    __table_args__ = (
        CheckConstraint("kind IN ('generate', 'evaluate')", name="ck_evaluation_job_kind"),
        CheckConstraint(STATES, name="ck_evaluation_job_status"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    # The run of an evaluation. Writing questions has no target.
    target_id: Mapped[str | None] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, index=True)
    completed: Mapped[int] = mapped_column(Integer)
    total: Mapped[int] = mapped_column(Integer)
    attempts: Mapped[int] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    finished_at: Mapped[str | None] = mapped_column(Text)
    # What to write questions from, and which documents are done.
    details: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))


class EvaluationSettings(Base):
    """The one model that writes questions, drafts good answers and judges."""

    __tablename__ = "evaluation_settings"
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(Text)
