from uuid import uuid4

from sqlalchemy import select

from app.core.errors import ServiceError
from app.models.ingestion_job import IngestionJob
from app.models.source import WebsitePage, WebsiteSource
from app.repositories.base import OrgRepository, row, utc_now
from app.repositories.ingestion_job_repository import WEBSITE, new_job, requeue_job

ACTIVE = ("queued", "crawling")
PAGE_WORK = ("queued", "fetching", "indexing")


class SourceRepository(OrgRepository):
    @staticmethod
    def new_page(org_id, source_id, url):
        return WebsitePage(id=str(uuid4()), org_id=org_id, source_id=source_id, url=url, status="queued", chunks=0)

    def enqueue(self, org_id, websites):
        ids = []
        job_ids = []
        with self.write(org_id) as session:
            for url, mode, limit, selection, extractor in websites:
                existing = session.scalar(select(WebsiteSource).where(
                    WebsiteSource.org_id == org_id, WebsiteSource.url == url, WebsiteSource.mode == mode))
                if existing is not None:
                    if extractor != existing.extractor:
                        raise ServiceError(409, "This page already uses a different extractor.")
                    ids.append(existing.id)
                    if selection is not None:
                        scope = self.append_selection(session, org_id, existing, selection)
                        if scope:
                            job_ids.append(self.queue_job(session, existing, scope))
                    continue
                source = WebsiteSource(id=str(uuid4()), org_id=org_id, url=url, mode=mode, page_limit=limit, extractor=extractor,
                                       status="queued", truncated=False, created_at=utc_now())
                session.add(source)
                session.flush()
                session.add_all(self.new_page(org_id, source.id, page_url) for page_url in (selection or [url]))
                job_ids.append(self.queue_job(session, source, selection))
                ids.append(source.id)
        return ids, job_ids

    def append_selection(self, session, org_id, source, selection):
        pages = {page.url: page for page in session.scalars(select(WebsitePage).where(
            WebsitePage.org_id == org_id, WebsitePage.source_id == source.id, WebsitePage.url.in_(selection),
        ))}
        scope = [url for url in selection if url not in pages or pages[url].status in ("failed", "skipped", "excluded")]
        if scope and source.status in ACTIVE:
            raise ServiceError(409, "Wait for the current website job before adding more pages.")
        for url in scope:
            if url in pages:
                page = pages[url]
                page.status, page.error = "queued", None
            else:
                session.add(self.new_page(org_id, source.id, url))
        return scope

    @staticmethod
    def queue_job(session, source, scope):
        source.status, source.error = "queued", None
        job = new_job(source.org_id, WEBSITE, source.id, source.url)
        if scope is not None:
            job.details, job.total = {"urls": scope}, len(scope)
        session.add(job)
        return job.id

    def list(self, org_id):
        with self.read() as session:
            sources = session.scalars(select(WebsiteSource).where(WebsiteSource.org_id == org_id)
                                      .order_by(WebsiteSource.created_at.desc())).all()
            pages = session.scalars(select(WebsitePage).where(WebsitePage.org_id == org_id)).all()
            grouped = {}
            for page in pages:
                grouped.setdefault(page.source_id, []).append(row(page))
            return [self.summary(source, grouped.get(source.id, [])) for source in sources]

    @staticmethod
    def summary(source, pages):
        visible = [page for page in pages if page["status"] != "excluded"]
        return {**row(source), "page_count": len(visible), "indexed_count": sum(p["status"] == "ready" for p in visible),
                "finished_count": sum(p["status"] not in PAGE_WORK for p in visible)}

    def require_source(self, session, org_id, source_id):
        return self.require(session, WebsiteSource, org_id, source_id, "Source or page not found.")

    def detail(self, org_id, source_id):
        with self.read() as session:
            source = self.require_source(session, org_id, source_id)
            pages = [row(page) for page in session.scalars(select(WebsitePage).where(
                WebsitePage.org_id == org_id, WebsitePage.source_id == source_id,
            ).order_by(WebsitePage.url != source.url, WebsitePage.url))]
            return {**self.summary(source, pages), "pages": pages}

    def get_page(self, org_id, source_id, page_id):
        with self.read() as session:
            page = self.find(session, WebsitePage, org_id, page_id)
            if page is None or page.source_id != source_id or page.status == "excluded":
                raise ServiceError(404, "Page not found.")
            return row(page)

    def next_page(self, org_id, source_id, seed_url, scope=None):
        with self.read() as session:
            query = select(WebsitePage).where(WebsitePage.org_id == org_id, WebsitePage.source_id == source_id,
                                              WebsitePage.status.in_(PAGE_WORK))
            if scope is not None:
                query = query.where(WebsitePage.url.in_(scope))
            page = session.scalar(query.order_by(WebsitePage.url != seed_url, WebsitePage.url).limit(1))
            return row(page) if page else None

    def update_page(self, org_id, page_id, **values):
        with self.write() as session:
            page = self.require(session, WebsitePage, org_id, page_id, "Source or page not found.")
            for key, value in values.items():
                setattr(page, key, value)

    def discover(self, org_id, source, urls):
        with self.write(org_id) as session:
            record = self.require_source(session, org_id, source["id"])
            existing = set(session.scalars(select(WebsitePage.url).where(
                WebsitePage.org_id == org_id, WebsitePage.source_id == record.id)))
            for url in urls:
                if url in existing:
                    continue
                if len(existing) >= record.page_limit:
                    record.truncated = True
                    break
                session.add(self.new_page(org_id, record.id, url))
                existing.add(url)

    def retry(self, org_id, source_id, job_id=None):
        with self.write(org_id) as session:
            source = self.require_source(session, org_id, source_id)
            if source.status not in ("failed", "partial"):
                raise ServiceError(409, "You can retry a site after it finishes with errors.")
            if job_id is None:
                job = session.scalar(select(IngestionJob).where(
                    IngestionJob.org_id == org_id, IngestionJob.kind == WEBSITE, IngestionJob.target_id == source_id,
                    IngestionJob.status == "failed",
                ).order_by(IngestionJob.created_at.desc()).limit(1))
            else:
                job = self.require(session, IngestionJob, org_id, job_id, "Source or page not found.")
                if job.kind != WEBSITE or job.target_id != source_id or job.status != "failed":
                    raise ServiceError(409, "Only failed jobs can be retried.")
            where = [WebsitePage.org_id == org_id, WebsitePage.source_id == source_id]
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
                job = new_job(org_id, WEBSITE, source.id, source.url)
                session.add(job)
            requeue_job(job)
            if source.mode == "selected":
                if scope is None:
                    pages = remaining
                job.details = {"urls": [page.url for page in pages]}
            job.completed, job.total = sum(page.status not in PAGE_WORK for page in pages), len(pages)
            return job.id

    def delete(self, org_id, source_id):
        with self.write(org_id) as session:
            session.delete(self.require_source(session, org_id, source_id))
