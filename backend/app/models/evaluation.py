from sqlalchemy import JSON, ForeignKey, Integer, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class EvaluationDataset(OrgOwned, Base):
    __tablename__ = "evaluation_datasets"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    document_id: Mapped[str] = mapped_column(Text, index=True)
    name: Mapped[str] = mapped_column(Text)
    revision: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(Text)
    source: Mapped[dict] = mapped_column(JSON)
    config: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(Text)


class EvaluationCase(OrgOwned, Base):
    __tablename__ = "evaluation_cases"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("evaluation_datasets.id", ondelete="CASCADE"), index=True)
    question: Mapped[str] = mapped_column(Text)
    reference_answer: Mapped[str] = mapped_column(Text)
    evidence: Mapped[list] = mapped_column(JSON)
    kind: Mapped[str] = mapped_column(Text)
    review_status: Mapped[str] = mapped_column(Text)
    # Order in the dataset: oldest first. UUIDs are random, so they cannot be used to order cases.
    position: Mapped[int] = mapped_column(Integer, server_default="0")


class EvaluationJob(OrgOwned, Base):
    __tablename__ = "evaluation_jobs"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    target_id: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, index=True)
    completed: Mapped[int] = mapped_column(Integer)
    total: Mapped[int] = mapped_column(Integer)
    attempts: Mapped[int] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    finished_at: Mapped[str | None] = mapped_column(Text)


class EvaluationRun(OrgOwned, Base):
    __tablename__ = "evaluation_runs"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("evaluation_datasets.id"))
    document_id: Mapped[str] = mapped_column(Text, index=True)
    revision: Mapped[int] = mapped_column(Integer)
    scope: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    config: Mapped[dict] = mapped_column(JSON)
    cases: Mapped[list] = mapped_column(JSON)
    corpus: Mapped[list] = mapped_column(JSON)
    summary: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(Text)


class EvaluationResult(OrgOwned, Base):
    __tablename__ = "evaluation_results"
    __table_args__ = (UniqueConstraint("run_id", "case_id"),)
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("evaluation_runs.id", ondelete="CASCADE"), index=True)
    case_id: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    data: Mapped[dict] = mapped_column(JSON)


class EvaluationSettings(Base):
    __tablename__ = "evaluation_settings"
    org_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), primary_key=True)
    values: Mapped[dict] = mapped_column(JSON)
