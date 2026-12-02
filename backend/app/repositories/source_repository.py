from contextlib import contextmanager
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ServiceError
from app.models.ingestion_job import IngestionJob
from app.models.source import WebsitePage, WebsiteSource
from app.repositories.document_repository import utc_now
from app.repositories.ingestion_job_repository import WEBSITE, new_job, requeue_job

ACTIVE = ("queued", "crawling")
PAGE_WORK = ("queued", "fetching", "indexing")


def row(item):
    return {column.key: getattr(item, column.key) for column in item.__table__.columns}


class SourceRepository:
    def __init__(self, engine):
        self.engine = engine

    @contextmanager
    def write(self):
        with self.engine.connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as session, session.begin():
                yield session

    @staticmethod
    def require(session, model, identifier):
        item = session.get(model, identifier)
        if item is None:
            raise ServiceError(404, "Source or page not found.")
        return item

    @staticmethod
    def new_page(source_id, url):
        return WebsitePage(id=str(uuid4()), source_id=source_id, url=url, status="queued", chunks=0)

    def enqueue(self, websites):
        ids = []
        job_ids = []
        with self.write() as session:
            for url, mode, limit, selection in websites:
                existing = session.scalar(select(WebsiteSource).where(WebsiteSource.url == url, WebsiteSource.mode == mode))
                if existing is not None:
                    ids.append(existing.id)
                    if selection is not None:
                        scope = self.append_selection(session, existing, selection)
                        if scope:
                            job_ids.append(self.queue_job(session, existing, scope))
                    continue
                source = WebsiteSource(id=str(uuid4()), url=url, mode=mode, page_limit=limit, status="queued",
                                       truncated=False, created_at=utc_now())
                session.add(source)
                session.flush()
                session.add_all(self.new_page(source.id, page_url) for page_url in (selection or [url]))
                job_ids.append(self.queue_job(session, source, selection))
                ids.append(source.id)
        return ids, job_ids

    def append_selection(self, session, source, selection):
        pages = {page.url: page for page in session.scalars(select(WebsitePage).where(
            WebsitePage.source_id == source.id, WebsitePage.url.in_(selection),
        ))}
        scope = [url for url in selection if url not in pages or pages[url].status in ("failed", "skipped", "excluded")]
        if scope and source.status in ACTIVE:
            raise ServiceError(409, "Wait for the current website job before adding more pages.")
        for url in scope:
            if url in pages:
                page = pages[url]
                page.status, page.error = "queued", None
            else:
                session.add(self.new_page(source.id, url))
        return scope

    @staticmethod
    def queue_job(session, source, scope):
        source.status, source.error = "queued", None
        job = new_job(WEBSITE, source.id, source.url)
        if scope is not None:
            job.details, job.total = {"urls": scope}, len(scope)
        session.add(job)
        return job.id

    def list(self):
        with Session(self.engine) as session:
            sources = session.scalars(select(WebsiteSource).order_by(WebsiteSource.created_at.desc())).all()
            pages = session.scalars(select(WebsitePage)).all()
            grouped = {}
            for page in pages:
                grouped.setdefault(page.source_id, []).append(row(page))
            return [self.summary(source, grouped.get(source.id, [])) for source in sources]

    @staticmethod
    def summary(source, pages):
        visible = [page for page in pages if page["status"] != "excluded"]
        return {**row(source), "page_count": len(visible), "indexed_count": sum(p["status"] == "ready" for p in visible),
                "finished_count": sum(p["status"] not in PAGE_WORK for p in visible)}

    def detail(self, source_id):
        with Session(self.engine) as session:
            source = self.require(session, WebsiteSource, source_id)
            pages = [row(page) for page in session.scalars(select(WebsitePage).where(WebsitePage.source_id == source_id)
                                                         .order_by(WebsitePage.url != source.url, WebsitePage.url))]
            return {**self.summary(source, pages), "pages": pages}

    def get_page(self, source_id: str, page_id: str) -> dict:
        with Session(self.engine) as session:
            page = session.get(WebsitePage, page_id)
            if page is None or page.source_id != source_id or page.status == "excluded":
                raise ServiceError(404, "Page not found.")
            return row(page)

    def next_page(self, source_id, seed_url, scope=None):
        with Session(self.engine) as session:
            query = select(WebsitePage).where(WebsitePage.source_id == source_id, WebsitePage.status.in_(PAGE_WORK))
            if scope is not None:
                query = query.where(WebsitePage.url.in_(scope))
            page = session.scalar(query.order_by(WebsitePage.url != seed_url, WebsitePage.url).limit(1))
            return row(page) if page else None

    def update_page(self, page_id, **values):
        with self.write() as session:
            page = self.require(session, WebsitePage, page_id)
            for key, value in values.items():
                setattr(page, key, value)

    def discover(self, source, urls):
        with self.write() as session:
            record = self.require(session, WebsiteSource, source["id"])
            existing = set(session.scalars(select(WebsitePage.url).where(WebsitePage.source_id == record.id)))
            for url in urls:
                if url in existing:
                    continue
                if len(existing) >= record.page_limit:
                    record.truncated = True
                    break
                session.add(self.new_page(record.id, url))
                existing.add(url)

    def retry(self, source_id, job_id=None):
        with self.write() as session:
            source = self.require(session, WebsiteSource, source_id)
            if source.status not in ("failed", "partial"):
                raise ServiceError(409, "You can retry a site after it finishes with errors.")
            if job_id is None:
                job = session.scalar(select(IngestionJob).where(
                    IngestionJob.kind == WEBSITE, IngestionJob.target_id == source_id,
                    IngestionJob.status == "failed",
                ).order_by(IngestionJob.created_at.desc()).limit(1))
            else:
                job = self.require(session, IngestionJob, job_id)
                if job.kind != WEBSITE or job.target_id != source_id or job.status != "failed":
                    raise ServiceError(409, "Only failed jobs can be retried.")
            where = [WebsitePage.source_id == source_id]
            scope = (job.details or {}).get("urls") if job_id is not None else None
            if scope is not None:
                where.append(WebsitePage.url.in_(scope))
            pages = session.scalars(select(WebsitePage).where(*where, WebsitePage.status != "excluded")).all()
            remaining = [page for page in pages if page.status in (*PAGE_WORK, "failed")]
            if not remaining:
                raise ServiceError(409, "There are no failed pages to retry.")
            for page in remaining:
                if page.status == "failed":
                    page.status, page.error = "queued", None
            source.status, source.error = "queued", None
            if job is None:
                job = new_job(WEBSITE, source.id, source.url)
                session.add(job)
            requeue_job(job)
            if source.mode == "selected":
                if scope is None:
                    pages = remaining
                job.details = {"urls": [page.url for page in pages]}
            job.completed, job.total = sum(page.status not in PAGE_WORK for page in pages), len(pages)
            return job.id

    def delete(self, source_id):
        with self.write() as session:
            session.delete(self.require(session, WebsiteSource, source_id))
