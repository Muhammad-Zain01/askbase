import logging
from functools import partial

from kombu.exceptions import OperationalError

from app.core.errors import ServiceError, safe_error_message
from app.repositories.ingestion_job_repository import DISCOVERY, FILE, WEBSITE
from app.schemas.rag import UploadAccepted
from app.services.website_crawler import WebsiteCrawler, normalize_url

logger = logging.getLogger(__name__)
QUEUE_UNAVAILABLE = "Could not reach the ingestion queue. Retry this job when Redis is available."


class IngestionJobsService:
    def __init__(self, repository, ingestion, sources, publish):
        self.repository = repository
        self.ingestion = ingestion
        self.sources = sources
        self.publish = publish

    def upload(self, filename, content):
        document_id, fingerprint, path = self.ingestion.upload_metadata(filename, content)
        with self.ingestion.mutations:
            # Save the bytes before advertising their availability to the worker.
            existed = (self.ingestion.settings.data_dir / path).exists()
            self.ingestion.save_upload(path, content)
            try:
                job, created = self.repository.submit_file(document_id, filename, fingerprint, path, len(content))
            except Exception:
                if not existed:
                    (self.ingestion.settings.data_dir / path).unlink(missing_ok=True)
                raise
        if created:
            self.dispatch(job["id"])
        return UploadAccepted(filename=filename, document_id=document_id, job_id=job["id"])

    def add_websites(self, body):
        if not self.ingestion.settings.api_key:
            raise ServiceError(503, "Set OPENROUTER_API_KEY to index website pages.")
        plans = {}
        for item in body.websites:
            url = normalize_url(item.url)
            key = (url, item.mode)
            limit, selection = item.page_limit if item.mode == "crawl" else 1, None
            if item.mode == "selected":
                result = self.discovery(item.discovery_id)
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
                plans[key] = (url, item.mode, limit, selection)
        with self.ingestion.mutations:
            ids, job_ids = self.sources.repository.enqueue(plans.values())
        for job_id in job_ids:
            self.dispatch(job_id)
        return {"source_ids": ids}

    def start_discovery(self, body):
        job_id, created = self.repository.submit_discovery(normalize_url(body.url), body.page_limit)
        if created:
            self.dispatch(job_id)
        return {"discovery_id": job_id}

    def discovery(self, discovery_id):
        job = self.repository.get(discovery_id)
        if not job or job["kind"] != DISCOVERY:
            raise ServiceError(404, "Website discovery not found.")
        options = job["details"]
        return {"id": discovery_id, "url": job["title"], "page_limit": options["page_limit"],
                "status": job["status"], "error": job["error"], "found": job["completed"],
                "urls": options.get("urls", []), "truncated": options.get("truncated", False)}

    def retry_website(self, source_id, job_id=None):
        with self.ingestion.mutations:
            job_id = self.sources.repository.retry(source_id, job_id)
        self.dispatch(job_id)
        return self.repository.get(job_id)

    def retry(self, job_id):
        job = self.repository.get(job_id)
        if not job:
            raise ServiceError(404, "Job not found.")
        if job["kind"] == WEBSITE:
            return self.retry_website(job["target_id"], job_id)
        with self.ingestion.mutations:
            if job["kind"] == DISCOVERY:
                self.repository.retry_discovery(job_id)
            else:
                self.repository.retry_file(job_id)
        self.dispatch(job_id)
        return self.repository.get(job_id)

    def dispatch(self, job_id):
        try:
            self.publish(job_id)
        except (OperationalError, OSError):
            logger.warning("Could not publish ingestion job %s", job_id)
            self.repository.fail_queued(job_id, QUEUE_UNAVAILABLE)

    def execute(self, job_id):
        job = self.repository.claim(job_id)
        if not job:
            return
        progress = partial(self.repository.progress, job_id)
        source_status = None
        source_error = None
        error = None
        discovery = None
        try:
            if job["kind"] == FILE:
                self.ingestion.index_upload(job["target_id"], lambda stage, done: progress(stage, done, 3))
                progress(None, 3, 3)
            elif job["kind"] == WEBSITE:
                scope = (job["details"] or {}).get("urls")
                source_status, source_error, error = self.sources.process(job["target_id"], progress, scope)
            else:
                limit = job["details"]["page_limit"]
                discovery = WebsiteCrawler(job["title"]).discover(limit, lambda count: progress("fetching", count, limit))
        except Exception as exc:
            logger.warning("Ingestion job %s failed (%s)", job_id, type(exc).__name__)
            error = safe_error_message(exc)
            if job["kind"] == WEBSITE:
                source_status, source_error = "failed", error
        self.repository.finish(job_id, error=error, source_status=source_status, source_error=source_error, discovery=discovery)
