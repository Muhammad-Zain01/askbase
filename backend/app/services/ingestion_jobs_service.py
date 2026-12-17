import logging

from app.core.errors import ServiceError, failure_kind, safe_error_message
from app.repositories.ingestion_job_repository import DISCOVERY, FILE, REINDEX, WEBSITE
from app.schemas.rag import UploadAccepted
from app.services.background_jobs import BackgroundJobs
from app.services.usage_service import UsageRecorder
from app.tools.web_results import approved_url
from app.services.website_crawler import WebsiteCrawler, normalize_url

logger = logging.getLogger(__name__)


class IngestionJobsService(BackgroundJobs):
    def __init__(self, repository, ingestion, sources, publish, usage: UsageRecorder):
        self.usage = usage
        super().__init__(repository, publish, "ingestion")
        self.ingestion = ingestion
        self.sources = sources

    def upload(self, org_id, filename, content):
        document_id, fingerprint, path = self.ingestion.upload_metadata(org_id, filename, content)
        with self.ingestion.mutations(org_id):
            # Save the bytes before advertising their availability to the worker.
            existed = (self.ingestion.settings.data_dir / path).exists()
            self.ingestion.save_upload(path, content)
            try:
                job, created = self.repository.submit_file(org_id, document_id, filename, fingerprint, path, len(content))
            except Exception:
                if not existed:
                    (self.ingestion.settings.data_dir / path).unlink(missing_ok=True)
                raise
        if created:
            self.dispatch(org_id, job["id"])
        return UploadAccepted(filename=filename, document_id=document_id, job_id=job["id"])

    def add_websites(self, org_id, body):
        self.ingestion.require_provider(org_id)
        plans = {}
        for item in body.websites:
            url = normalize_url(item.url)
            if item.extractor:
                self.sources.tools.provider(item.extractor)
                _, origins = self.sources.tools.repository.credentials(org_id, item.extractor)
                approved_url(item.url, origins)
            key = (url, item.mode)
            limit, selection = item.page_limit if item.mode == "crawl" else 1, None
            if item.mode == "selected":
                result = self.discovery(org_id, item.discovery_id)
                if result["status"] != "completed" or result["url"] != url:
                    raise ServiceError(409, "Finish discovering pages for this URL before adding the source.")
                selection = list(dict.fromkeys(normalize_url(page) for page in item.selected_urls))
                if not set(selection).issubset(result["urls"]):
                    raise ServiceError(422, "Select only URLs from this website discovery.")
                limit = result["page_limit"]
                if previous := plans.get(key):
                    limit = max(limit, previous[2])
                    selection = list(dict.fromkeys([*previous[3], *selection]))
            if key not in plans or selection is not None:
                plans[key] = (url, item.mode, limit, selection, item.extractor)
        with self.ingestion.mutations(org_id):
            ids, job_ids = self.sources.repository.enqueue(org_id, plans.values())
        for job_id in job_ids:
            self.dispatch(org_id, job_id)
        return {"source_ids": ids}

    def start_discovery(self, org_id, body):
        job_id, created = self.repository.submit_discovery(org_id, normalize_url(body.url), body.page_limit)
        if created:
            self.dispatch(org_id, job_id)
        return {"discovery_id": job_id}

    def discovery(self, org_id, discovery_id):
        job = self.repository.get(org_id, discovery_id)
        if not job or job["kind"] != DISCOVERY:
            raise ServiceError(404, "Website discovery not found.")
        options = job["details"]
        return {"id": discovery_id, "url": job["title"], "page_limit": options["page_limit"],
                "status": job["status"], "error": job["error"], "found": job["completed"],
                "urls": options.get("urls", []), "truncated": options.get("truncated", False)}

    def retry_website(self, org_id, source_id, job_id=None):
        with self.ingestion.mutations(org_id):
            job_id = self.sources.repository.retry(org_id, source_id, job_id)
        self.dispatch(org_id, job_id)
        return self.repository.get(org_id, job_id)

    def retry(self, org_id, job_id):
        job = self.repository.get(org_id, job_id)
        if not job:
            raise ServiceError(404, "Job not found.")
        if job["kind"] == WEBSITE:
            return self.retry_website(org_id, job["target_id"], job_id)
        with self.ingestion.mutations(org_id):
            if job["kind"] in (DISCOVERY, REINDEX):
                self.repository.retry_failed(org_id, job_id)
            else:
                self.repository.retry_file(org_id, job_id)
        self.dispatch(org_id, job_id)
        return self.repository.get(org_id, job_id)

    def process(self, job):
        channel = {FILE: "ingestion", REINDEX: "reindex", WEBSITE: "import", DISCOVERY: "import"}[job["kind"]]
        with self.usage.scope(job["org_id"], channel, job_id=job["id"]):
            self._process(job)

    def _process(self, job):
        org_id, job_id = job["org_id"], job["id"]

        def progress(*args):
            if self.stop_event.is_set():
                raise ServiceError(503, "Interrupted by shutdown. Retry to continue indexing.")
            self.repository.progress(org_id, job_id, *args, attempt=job["attempts"])

        source_status = None
        source_error = None
        error = None
        discovery = None
        try:
            if job["kind"] == FILE:
                self.ingestion.index_upload(org_id, job["target_id"], lambda stage, done: progress(stage, done, 3))
                progress(None, 3, 3)
            elif job["kind"] == REINDEX:
                self.reindex(org_id, progress)
            elif job["kind"] == WEBSITE:
                scope = (job["details"] or {}).get("urls")
                source_status, source_error, error = self.sources.process(org_id, job["target_id"], progress, scope)
            else:
                limit = job["details"]["page_limit"]
                discovery = WebsiteCrawler(job["title"]).discover(limit, lambda count: progress("fetching", count, limit))
        except Exception as exc:
            logger.warning("Ingestion job %s failed (%s)", job_id, failure_kind(exc))
            error = safe_error_message(exc)
            if job["kind"] == WEBSITE:
                source_status, source_error = "failed", error
        requeued = self.repository.finish(org_id, job_id, attempt=job["attempts"], error=error,
                                          source_status=source_status,
                                          source_error=source_error, discovery=discovery)
        if requeued:
            self.dispatch(org_id, job_id)

    def reindex(self, org_id, progress):
        """Rebuild the draft with one pipeline snapshot. A later settings change queues another pass."""
        lock = self.ingestion.vectors.corpus_lock(org_id)
        if not lock.acquire(blocking=False):
            raise ServiceError(409, "An evaluation is using the draft. Retry this job when it finishes.")
        try:
            pipeline = self.ingestion.settings_service.draft_pipeline(org_id)
            self.ingestion.models.require_embedding(org_id, pipeline)
            progress("indexing", 0, 1)
            self.ingestion.vectors.reset_draft(org_id)
            documents = [document for document in self.ingestion.records.list_documents(org_id)
                         if document["status"] == "ready" or document["chunk_count"] > 0]
            failed = 0
            for done, document in enumerate(documents):
                progress("indexing", done, len(documents))
                try:
                    self.reindex_document(org_id, document, pipeline)
                except ServiceError:
                    failed += 1
            progress("indexing", len(documents), len(documents))
        finally:
            lock.release()
        if failed:
            raise ServiceError(502, f"{failed} of {len(documents)} documents could not be indexed again. "
                                    "Retry this job to try them again.")

    def reindex_document(self, org_id, document, pipeline):
        page = None
        if document.get("source_id"):
            page = self.sources.repository.get_page(org_id, document["source_id"], document["id"])
        chunks = self.ingestion.reindex(org_id, document["id"], pipeline, page)
        if page:
            self.sources.repository.update_page(org_id, page["id"], chunks=chunks)
