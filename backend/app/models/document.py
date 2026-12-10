from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, OrgOwned


class Document(OrgOwned, Base):
    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint("org_id", "filename", "content_hash"),
        CheckConstraint("size_bytes >= 0"),
        CheckConstraint("status IN ('pending', 'processing', 'ready', 'failed')"),
        CheckConstraint("chunk_count >= 0"),
    )
    # Preserve SQLite's existing TEXT PRIMARY KEY DDL during ORM adoption.
    id: Mapped[str] = mapped_column(Text, primary_key=True, nullable=True)
    filename: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(Text)
    storage_path: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(Text, server_default=text("'pending'"))
    chunk_count: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    last_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)
    attempts: Mapped[list["IngestionAttempt"]] = relationship(
        back_populates="document", cascade="all, delete-orphan", passive_deletes=True,
    )


class IngestionAttempt(OrgOwned, Base):
    __tablename__ = "ingestion_attempts"
    __table_args__ = (
        UniqueConstraint("document_id", "attempt_number"),
        CheckConstraint("attempt_number > 0"),
        CheckConstraint("status IN ('processing', 'succeeded', 'failed')"),
        Index("idx_attempts_document", "document_id", "started_at"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True, nullable=True)
    document_id: Mapped[str] = mapped_column(
        Text, ForeignKey("documents.id", ondelete="CASCADE"),
    )
    attempt_number: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(Text)
    started_at: Mapped[str] = mapped_column(Text)
    finished_at: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    document: Mapped[Document] = relationship(back_populates="attempts")
