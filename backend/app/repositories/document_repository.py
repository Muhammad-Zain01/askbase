from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.errors import ServiceError
from app.db.database import create_database_engine, upgrade_database
from app.models.document import Document, IngestionAttempt
from app.models.ingestion_job import IngestionJob
from app.models.source import WebsitePage


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class DocumentRepository:
    def __init__(self, database_path: Path, *, recover_ingestion: bool = True):
        self.engine = create_database_engine(database_path)
        try:
            upgrade_database(self.engine)
            self.sessions = sessionmaker(self.engine)
            if recover_ingestion:
                self.recover_interrupted()
        except Exception:
            self.engine.dispose()
            raise

    def close(self) -> None:
        self.engine.dispose()

    def recover_interrupted(self) -> None:
        now = utc_now()
        error = "Ingestion was interrupted by a restart. Retry the job or upload the file again."
        with self.sessions.begin() as session:
            session.execute(update(IngestionAttempt).where(
                IngestionAttempt.status == "processing",
            ).values(status="failed", finished_at=now, error=error))
            session.execute(update(Document).where(
                Document.status == "processing",
            ).values(status="failed", last_error=error, updated_at=now))

    def begin(self, document_id: str, filename: str, fingerprint: str, storage_path: str, size: int) -> str:
        now = utc_now()
        attempt_id = str(uuid4())
        # Reserve SQLite's writer before checking state to serialize competing uploads.
        with self.engine.connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as session, session.begin():
                document = session.get(Document, document_id)
                if document and document.status == "processing":
                    raise ServiceError(409, "This document is already being ingested.")
                if document is None:
                    document = Document(
                        id=document_id, filename=filename, content_hash=fingerprint,
                        storage_path=storage_path, size_bytes=size, created_at=now,
                        updated_at=now, status="processing", chunk_count=0,
                    )
                    session.add(document)
                else:
                    document.status = "processing"
                    document.last_error = None
                    document.updated_at = now
                number = session.scalar(select(
                    func.coalesce(func.max(IngestionAttempt.attempt_number), 0) + 1,
                ).where(IngestionAttempt.document_id == document_id))
                session.add(IngestionAttempt(
                    id=attempt_id, document=document, attempt_number=number,
                    status="processing", started_at=now,
                ))
        return attempt_id

    def finish(self, document_id: str, attempt_id: str, chunks: int | None = None, error: str | None = None):
        now = utc_now()
        with self.sessions.begin() as session:
            attempt = session.get(IngestionAttempt, attempt_id)
            document = session.get(Document, document_id)
            if attempt is None or document is None or attempt.document_id != document_id:
                raise ServiceError(404, "Ingestion attempt not found.")
            attempt.status = "failed" if error else "succeeded"
            attempt.finished_at = now
            attempt.error = error
            document.status = "failed" if error else "ready"
            document.updated_at = now
            document.last_error = error
            if chunks is not None:
                document.chunk_count = chunks

    def list_documents(self) -> list[dict]:
        count = select(func.count(IngestionAttempt.id)).where(
            IngestionAttempt.document_id == Document.id,
        ).correlate(Document).scalar_subquery()
        with self.sessions() as session:
            rows = session.execute(select(Document, count, WebsitePage).outerjoin(
                WebsitePage, WebsitePage.id == Document.id,
            ).order_by(Document.created_at.desc()))
            return [
                {**{column.key: getattr(document, column.key) for column in Document.__table__.columns},
                 "attempt_count": attempt_count,
                 **({"filename": web.title or web.url, "source_id": web.source_id,
                     "source_url": web.resolved_url or web.url} if web else {})}
                for document, attempt_count, web in rows
            ]

    def get(self, document_id: str) -> dict:
        with self.sessions() as session:
            document = session.get(Document, document_id)
            if document is None:
                raise ServiceError(404, "Document not found.")
            values = {column.key: getattr(document, column.key) for column in Document.__table__.columns}
            website_page = session.get(WebsitePage, document_id)
            if website_page is not None:
                values["source_id"] = website_page.source_id
            return values

    def delete(self, document_id: str) -> None:
        with self.sessions.begin() as session:
            document = session.get(Document, document_id)
            if document is not None:
                session.delete(document)

    def has_active_upload(self, document_id: str) -> bool:
        with self.sessions() as session:
            return session.scalar(select(IngestionJob.id).where(
                IngestionJob.kind == "ingest_file", IngestionJob.target_id == document_id,
                IngestionJob.status.in_(("queued", "running")),
            ).limit(1)) is not None

    def record_incomplete_deletion(self, document_id: str, error: str) -> None:
        with self.sessions.begin() as session:
            session.execute(update(Document).where(Document.id == document_id).values(
                status="failed", chunk_count=0, last_error=error, updated_at=utc_now(),
            ))

    def list_attempts(self, document_id: str) -> list[dict]:
        with self.sessions() as session:
            if session.get(Document, document_id) is None:
                raise ServiceError(404, "Document not found.")
            attempts = session.scalars(select(IngestionAttempt).where(
                IngestionAttempt.document_id == document_id,
            ).order_by(IngestionAttempt.attempt_number))
            return [
                {column.key: getattr(attempt, column.key) for column in IngestionAttempt.__table__.columns}
                for attempt in attempts
            ]
