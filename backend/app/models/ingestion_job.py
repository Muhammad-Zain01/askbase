from sqlalchemy import JSON, CheckConstraint, Index, Integer, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class IngestionJob(OrgOwned, Base):
    __tablename__ = "ingestion_jobs"
    __table_args__ = (
        CheckConstraint("kind IN ('ingest_file', 'ingest_website', 'discover_website', 'reindex_draft')", name="ck_ingestion_jobs_kind"),
        CheckConstraint("status IN ('queued', 'running', 'completed', 'failed')", name="ck_ingestion_jobs_status"),
        Index("ix_ingestion_jobs_status", "status"),
        Index("uq_active_ingestion_job", "org_id", "kind", "target_id", unique=True,
              postgresql_where=text("status IN ('queued', 'running')")),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    target_id: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    stage: Mapped[str | None] = mapped_column(Text)
    completed: Mapped[int] = mapped_column(Integer)
    total: Mapped[int] = mapped_column(Integer)
    attempts: Mapped[int] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    finished_at: Mapped[str | None] = mapped_column(Text)
    details: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
