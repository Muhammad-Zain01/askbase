from uuid import uuid4

from sqlalchemy import case, or_, select, update
from sqlalchemy.orm import defer

from app.core.errors import ServiceError
from app.models.document import Document
from app.models.ingestion_job import IngestionJob as Job
from app.models.organization import OrganizationSettings
from app.models.source import WebsiteSource
from app.repositories.base import OrgRepository, row, utc_now

FILE = "ingest_file"
WEBSITE = "ingest_website"
DISCOVERY = "discover_website"
REINDEX = "reindex_draft"
ACTIVE = ("queued", "running")
INTERRUPTED = "Indexing was interrupted by a worker restart. Retry this job to use the saved file."


def job_row(job, *, include_details=True):
    return row(job, exclude=() if include_details else ("details",))


def new_job(org_id, kind, target_id, title):
    return Job(id=str(uuid4()), org_id=org_id, kind=kind, target_id=target_id, title=title, status="queued",
               completed=0, total=3 if kind == FILE else 1, attempts=0, created_at=utc_now())


def requeue_job(job):
    job.status, job.stage, job.error, job.finished_at = "queued", None, None, None
    if job.kind in (FILE, DISCOVERY, REINDEX):
        job.completed = 0


class IngestionJobRepository(OrgRepository):
    def get(self, org_id, job_id):
        with self.read() as session:
            job = self.find(session, Job, org_id, job_id)
            return job_row(job) if job else None

    def submit_discovery(self, org_id, url, limit):
        with self.write(org_id) as session:
            active = session.scalar(select(Job).where(
                Job.org_id == org_id, Job.kind == DISCOVERY, Job.title == url, Job.status.in_(ACTIVE),
                Job.details["page_limit"].as_integer() == limit,
            ))
            if active:
                return active.id, False
            job = new_job(org_id, DISCOVERY, "", url)
            job.target_id, job.total, job.details = job.id, limit, {"page_limit": limit}
            session.add(job)
            return job.id, True

    @staticmethod
    def queue_reindex(session, org_id) -> str | None:
        """Record an indexing-settings change in the same transaction as the settings."""
        active = session.scalar(select(Job).where(
            Job.org_id == org_id, Job.kind == REINDEX, Job.status.in_(ACTIVE)))
        if active:
            if active.status == "running":
                active.details = {"reindex_again": True}
            return None
        job = new_job(org_id, REINDEX, org_id, "Index documents again")
        session.add(job)
        return job.id

    def draft_stale(self, org_id):
        """True when the newest re-index of the draft has not completed, so the draft does not match its settings."""
        with self.read() as session:
            status = session.scalar(select(Job.status).where(Job.org_id == org_id, Job.kind == REINDEX)
                                    .order_by(Job.created_at.desc(), Job.id.desc()).limit(1))
            return status is not None and status != "completed"

    def retry_failed(self, org_id, job_id):
        with self.write(org_id) as session:
            job = self.require(session, Job, org_id, job_id, "Job not found.")
            if job.status != "failed":
                raise ServiceError(409, "Only failed jobs can be retried.")
            if job.kind == REINDEX:
                newest = session.scalar(select(Job.id).where(Job.org_id == org_id, Job.kind == REINDEX)
                                        .order_by(Job.created_at.desc(), Job.id.desc()).limit(1))
                if newest != job.id:
                    raise ServiceError(409, "A newer rebuild supersedes this job. Check the latest rebuild.")
            requeue_job(job)

    def submit_file(self, org_id, document_id, filename, fingerprint, path, size):
        now = utc_now()
        with self.write(org_id) as session:
            active = session.scalar(select(Job).where(
                Job.org_id == org_id, Job.kind == FILE, Job.target_id == document_id, Job.status.in_(ACTIVE),
            ))
            if active:
                return job_row(active), False
            document = self.find(session, Document, org_id, document_id)
            if document is None:
                document = Document(id=document_id, org_id=org_id, filename=filename, content_hash=fingerprint,
                                    storage_path=path, size_bytes=size, created_at=now, updated_at=now, chunk_count=0)
                session.add(document)
            elif document.status == "processing":
                raise ServiceError(409, "This document is already being indexed.")
            if document.status != "ready":
                document.status, document.updated_at, document.last_error = "pending", now, None
            job = new_job(org_id, FILE, document_id, filename)
            session.add(job)
            session.flush()
            return job_row(job), True

    def retry_file(self, org_id, job_id):
        with self.write(org_id) as session:
            job = self.find(session, Job, org_id, job_id)
            if job is None or job.kind != FILE:
                raise ServiceError(404, "Ingestion job not found.")
            if job.status != "failed":
                raise ServiceError(409, "Only failed jobs can be retried.")
            document = self.find(session, Document, org_id, job.target_id)
            if document is None:
                raise ServiceError(404, "The source file was deleted.")
            active = session.scalar(select(Job.id).where(
                Job.org_id == org_id, Job.kind == FILE, Job.target_id == document.id, Job.status.in_(ACTIVE),
            ))
            if active or document.status == "processing":
                raise ServiceError(409, "This document already has an active job.")
            if document.status != "ready":
                document.status, document.updated_at, document.last_error = "pending", utc_now(), None
            requeue_job(job)

    def claim(self, org_id, job_id):
        with self.write(org_id) as session:
            job = self.find(session, Job, org_id, job_id)
            if job is None or job.status != "queued":
                return None
            if job.kind == WEBSITE:
                source = self.find(session, WebsiteSource, org_id, job.target_id)
                if source is None or source.status != "queued":
                    self.set_finished(job, "failed", "The website source is no longer queued.")
                    return None
                source.status = "crawling"
            job.status, job.attempts = "running", job.attempts + 1
            if job.kind == REINDEX:
                job.details = None
            return job_row(job)

    def progress(self, org_id, job_id, stage, completed, total, *, attempt):
        with self.write(org_id) as session:
            job = self.require(session, Job, org_id, job_id, "Job not found.")
            if job.status != "running" or job.attempts != attempt:
                raise ServiceError(409, "A newer job attempt has taken over.")
            job.stage, job.completed, job.total = stage, completed, total

    @staticmethod
    def set_finished(job, status, error=None):
        job.status, job.error, job.finished_at = status, error, utc_now()
        if status == "completed":
            job.stage = None

    def finish(self, org_id, job_id, *, attempt, error=None, source_status=None, source_error=None, discovery=None) -> bool:
        with self.write(org_id) as session:
            job = self.require(session, Job, org_id, job_id, "Job not found.")
            if job.status != "running" or job.attempts != attempt:
                return False
            if job.kind == REINDEX and (job.details or {}).get("reindex_again"):
                requeue_job(job)
                return True
            if job.kind == REINDEX and not error:
                session.get(OrganizationSettings, org_id).previous_index = None
            self.set_finished(job, "failed" if error else "completed", error)
            if discovery is not None:
                urls, truncated = discovery
                job.details = {**job.details, "urls": urls, "truncated": truncated}
                job.completed = job.total = len(urls)
            if source_status:
                source = self.find(session, WebsiteSource, org_id, job.target_id)
                if source is not None:
                    source.status, source.error = source_status, source_error
            elif error:
                document = self.find(session, Document, org_id, job.target_id) if job.kind == FILE else None
                if document and document.status == "pending":
                    document.status, document.last_error, document.updated_at = "failed", error, utc_now()
            return False

    def fail_queued(self, org_id, job_id, error):
        with self.write(org_id) as session:
            job = self.find(session, Job, org_id, job_id)
            if job is None or job.status != "queued":
                return
            self.set_finished(job, "failed", error)
            if job.kind == FILE:
                document = self.find(session, Document, org_id, job.target_id)
                if document is not None and document.status == "pending":
                    document.status, document.last_error, document.updated_at = "failed", error, utc_now()
            elif job.kind == WEBSITE:
                source = self.find(session, WebsiteSource, org_id, job.target_id)
                if source is not None:
                    source.status, source.error = "failed", error

    def recover(self, org_id):
        """Only the worker recovers abandoned work. Saved website pages can resume without a fetch."""
        with self.write(org_id) as session:
            for job in session.scalars(select(Job).where(Job.org_id == org_id, Job.status == "running")):
                if job.kind == FILE:
                    self.set_finished(job, "failed", INTERRUPTED)
                    document = self.find(session, Document, org_id, job.target_id)
                    if document and document.status == "pending":
                        document.status, document.last_error, document.updated_at = "failed", INTERRUPTED, utc_now()
                else:
                    requeue_job(job)
            session.execute(update(WebsiteSource).where(
                WebsiteSource.org_id == org_id, WebsiteSource.status == "crawling").values(status="queued"))
            websites = session.scalars(select(WebsiteSource).where(
                WebsiteSource.org_id == org_id, WebsiteSource.status == "queued"))
            for source in websites:
                active = session.scalar(select(Job.id).where(
                    Job.org_id == org_id, Job.kind == WEBSITE, Job.target_id == source.id, Job.status.in_(ACTIVE),
                ))
                if active is None:
                    session.add(new_job(org_id, WEBSITE, source.id, source.url))

    def queued_ids(self, org_id):
        with self.read() as session:
            return list(session.scalars(select(Job.id).where(
                Job.org_id == org_id, Job.status == "queued").order_by(Job.created_at, Job.id)))

    def overview(self, org_id, history_limit):
        active = Job.status.in_(ACTIVE)
        history = select(Job.id).where(Job.org_id == org_id, ~active).order_by(
            Job.finished_at.desc(), Job.created_at.desc(), Job.id).limit(history_limit)
        latest_rebuild = (select(Job.id).where(Job.org_id == org_id, Job.kind == REINDEX)
                          .order_by(Job.created_at.desc(), Job.id.desc()).limit(1).correlate(None).scalar_subquery())
        exists = case((Job.kind == FILE, Document.id.is_not(None)), (Job.kind == DISCOVERY, True),
                      (Job.kind == REINDEX, Job.id == latest_rebuild),
                      else_=WebsiteSource.id.is_not(None))
        query = (select(Job, exists).options(defer(Job.details))
                 .outerjoin(Document, (Job.kind == FILE) & (Job.target_id == Document.id) & (Document.org_id == org_id))
                 .outerjoin(WebsiteSource, (Job.kind == WEBSITE) & (Job.target_id == WebsiteSource.id)
                            & (WebsiteSource.org_id == org_id))
                 .where(Job.org_id == org_id, or_(active, Job.id.in_(history))))
        with self.read() as session:
            return [{**job_row(job, include_details=False), "target_available": available}
                    for job, available in session.execute(query)]
