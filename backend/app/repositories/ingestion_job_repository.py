from contextlib import contextmanager
from uuid import uuid4

from sqlalchemy import case, or_, select, update
from sqlalchemy.orm import Session, defer

from app.core.errors import ServiceError
from app.models.document import Document
from app.models.ingestion_job import IngestionJob as Job
from app.models.source import WebsiteSource
from app.repositories.document_repository import utc_now

FILE = "ingest_file"
WEBSITE = "ingest_website"
DISCOVERY = "discover_website"
ACTIVE = ("queued", "running")
INTERRUPTED = "Indexing was interrupted by a worker restart. Retry this job to use the saved file."


def job_row(job, *, include_details=True):
    return {column.key: getattr(job, column.key) for column in Job.__table__.columns
            if include_details or column.key != "details"}


def new_job(kind, target_id, title):
    return Job(id=str(uuid4()), kind=kind, target_id=target_id, title=title, status="queued",
               completed=0, total=3 if kind == FILE else 1, attempts=0, created_at=utc_now())


def requeue_job(job):
    job.status, job.stage, job.error, job.finished_at = "queued", None, None, None
    if job.kind in (FILE, DISCOVERY):
        job.completed = 0


class IngestionJobRepository:
    def __init__(self, engine):
        self.engine = engine

    @contextmanager
    def write(self):
        with self.engine.connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as session, session.begin():
                yield session

    def get(self, job_id):
        with Session(self.engine) as session:
            job = session.get(Job, job_id)
            return job_row(job) if job else None

    def submit_discovery(self, url, limit):
        with self.write() as session:
            active = session.scalar(select(Job).where(
                Job.kind == DISCOVERY, Job.title == url, Job.status.in_(ACTIVE),
                Job.details["page_limit"].as_integer() == limit,
            ))
            if active:
                return active.id, False
            job = new_job(DISCOVERY, "", url)
            job.target_id, job.total, job.details = job.id, limit, {"page_limit": limit}
            session.add(job)
            return job.id, True

    def retry_discovery(self, job_id):
        with self.write() as session:
            job = session.get(Job, job_id)
            if job.status != "failed":
                raise ServiceError(409, "Only failed jobs can be retried.")
            requeue_job(job)

    def submit_file(self, document_id, filename, fingerprint, path, size):
        now = utc_now()
        with self.write() as session:
            active = session.scalar(select(Job).where(
                Job.kind == FILE, Job.target_id == document_id, Job.status.in_(ACTIVE),
            ))
            if active:
                return job_row(active), False
            document = session.get(Document, document_id)
            if document is None:
                document = Document(id=document_id, filename=filename, content_hash=fingerprint,
                                    storage_path=path, size_bytes=size, created_at=now, chunk_count=0)
                session.add(document)
            elif document.status == "processing":
                raise ServiceError(409, "This document is already being indexed.")
            if document.status != "ready":
                document.status, document.updated_at, document.last_error = "pending", now, None
            job = new_job(FILE, document_id, filename)
            session.add(job)
            session.flush()
            return job_row(job), True

    def retry_file(self, job_id):
        with self.write() as session:
            job = session.get(Job, job_id)
            if job is None or job.kind != FILE:
                raise ServiceError(404, "Ingestion job not found.")
            if job.status != "failed":
                raise ServiceError(409, "Only failed jobs can be retried.")
            document = session.get(Document, job.target_id)
            if document is None:
                raise ServiceError(404, "The source file was deleted.")
            active = session.scalar(select(Job.id).where(
                Job.kind == FILE, Job.target_id == document.id, Job.status.in_(ACTIVE),
            ))
            if active or document.status == "processing":
                raise ServiceError(409, "This document already has an active job.")
            if document.status != "ready":
                document.status, document.updated_at, document.last_error = "pending", utc_now(), None
            requeue_job(job)

    def claim(self, job_id):
        with self.write() as session:
            job = session.get(Job, job_id)
            if job is None or job.status != "queued":
                return None
            if job.kind == WEBSITE:
                source = session.get(WebsiteSource, job.target_id)
                if source is None or source.status != "queued":
                    self.set_finished(job, "failed", "The website source is no longer queued.")
                    return None
                source.status = "crawling"
            job.status, job.attempts = "running", job.attempts + 1
            return job_row(job)

    def progress(self, job_id, stage, completed, total):
        with self.write() as session:
            job = session.get(Job, job_id)
            job.stage, job.completed, job.total = stage, completed, total

    @staticmethod
    def set_finished(job, status, error=None):
        job.status, job.error, job.finished_at = status, error, utc_now()
        if status == "completed":
            job.stage = None

    def finish(self, job_id, *, error=None, source_status=None, source_error=None, discovery=None):
        with self.write() as session:
            job = session.get(Job, job_id)
            self.set_finished(job, "failed" if error else "completed", error)
            if discovery is not None:
                urls, truncated = discovery
                job.details = {**job.details, "urls": urls, "truncated": truncated}
                job.completed = job.total = len(urls)
            if source_status:
                source = session.get(WebsiteSource, job.target_id)
                if source is not None:
                    source.status, source.error = source_status, source_error
            elif error:
                document = session.get(Document, job.target_id) if job.kind == FILE else None
                if document and document.status == "pending":
                    document.status, document.last_error, document.updated_at = "failed", error, utc_now()

    def fail_queued(self, job_id, error):
        with self.write() as session:
            job = session.get(Job, job_id)
            if job is None or job.status != "queued":
                return
            self.set_finished(job, "failed", error)
            if job.kind == FILE:
                document = session.get(Document, job.target_id)
                if document is not None and document.status == "pending":
                    document.status, document.last_error, document.updated_at = "failed", error, utc_now()
            elif job.kind == WEBSITE:
                source = session.get(WebsiteSource, job.target_id)
                if source is not None:
                    source.status, source.error = "failed", error

    def recover(self):
        """Only the worker recovers abandoned work. Saved website pages can resume without a fetch."""
        with self.write() as session:
            for job in session.scalars(select(Job).where(Job.status == "running")):
                if job.kind == FILE:
                    self.set_finished(job, "failed", INTERRUPTED)
                    document = session.get(Document, job.target_id)
                    if document and document.status == "pending":
                        document.status, document.last_error, document.updated_at = "failed", INTERRUPTED, utc_now()
                else:
                    requeue_job(job)
            session.execute(update(WebsiteSource).where(WebsiteSource.status == "crawling").values(status="queued"))
            websites = session.scalars(select(WebsiteSource).where(WebsiteSource.status == "queued"))
            for source in websites:
                active = session.scalar(select(Job.id).where(
                    Job.kind == WEBSITE, Job.target_id == source.id, Job.status.in_(ACTIVE),
                ))
                if active is None:
                    session.add(new_job(WEBSITE, source.id, source.url))

    def queued_ids(self):
        with Session(self.engine) as session:
            return list(session.scalars(select(Job.id).where(Job.status == "queued").order_by(Job.created_at, Job.id)))

    def overview(self, history_limit):
        active = Job.status.in_(ACTIVE)
        history = select(Job.id).where(~active).order_by(Job.finished_at.desc(), Job.created_at.desc(), Job.id).limit(history_limit)
        exists = case((Job.kind == FILE, Document.id.is_not(None)), (Job.kind == DISCOVERY, True),
                      else_=WebsiteSource.id.is_not(None))
        query = (select(Job, exists).options(defer(Job.details))
                 .outerjoin(Document, (Job.kind == FILE) & (Job.target_id == Document.id))
                 .outerjoin(WebsiteSource, (Job.kind == WEBSITE) & (Job.target_id == WebsiteSource.id))
                 .where(or_(active, Job.id.in_(history))))
        with Session(self.engine) as session:
            return [{**job_row(job, include_details=False), "target_available": available} for job, available in session.execute(query)]
