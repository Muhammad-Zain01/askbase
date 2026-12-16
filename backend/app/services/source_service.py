import logging

from app.core.errors import ServiceError, failure_kind, safe_error_message
from app.repositories.source_repository import ACTIVE, PAGE_WORK
from app.services.website_crawler import WebsiteCrawler

logger = logging.getLogger("uvicorn.error")


class SourceService:
    """Source management and the crawl pipeline invoked by the ingestion worker."""

    def __init__(self, repository, ingestion, tools):
        self.tools = tools
        self.repository = repository
        self.ingestion = ingestion

    def list(self, org_id):
        return self.repository.list(org_id)

    def detail(self, org_id, source_id):
        return self.repository.detail(org_id, source_id)

    def page_content(self, org_id: str, source_id: str, page_id: str) -> str | None:
        page = self.repository.get_page(org_id, source_id, page_id)
        try:
            return self.ingestion.website_file(page["id"]).read_text(encoding="utf-8")
        except FileNotFoundError:
            return None
        except (OSError, UnicodeError) as exc:
            raise ServiceError(500, "Could not read the saved page content.") from exc

    def delete(self, org_id, source_id, page_id=None):
        with self.ingestion.mutations(org_id):
            source = self.repository.detail(org_id, source_id)
            if source["status"] in ACTIVE:
                raise ServiceError(409, "Wait for the scrape to finish before deleting it.")
            pages = source["pages"]
            if page_id:
                pages = [page for page in pages if page["id"] == page_id and page["status"] != "excluded"]
                if not pages:
                    raise ServiceError(404, "Page not found.")
            lock = self.ingestion.vectors.corpus_lock(org_id)
            if not lock.acquire(blocking=False):
                raise ServiceError(409, "The index is busy. Try deleting again when indexing or evaluation finishes.")
            try:
                for page in pages:
                    if page["status"] == "excluded":
                        continue
                    self.remove_page_content(org_id, page)
                    self.repository.update_page(org_id, page["id"], status="excluded", chunks=0, error=None)
                if page_id is None:
                    self.repository.delete(org_id, source_id)
            finally:
                lock.release()

    def remove_page_content(self, org_id, page):
        try:
            self.ingestion.delete_document(org_id, page["id"], website_owned=True)
        except ServiceError as exc:
            if exc.status_code != 404:
                raise
            # Fetching can succeed before any document record exists.
            try:
                self.ingestion.website_file(page["id"]).unlink(missing_ok=True)
            except OSError as error:
                raise ServiceError(500, "The saved Markdown could not be deleted. Try again.") from error

    def process(self, org_id, source_id, progress, scope=None):
        source = self.repository.detail(org_id, source_id)
        crawler = WebsiteCrawler(source["url"])
        selected = set(scope) if scope is not None else None

        def job_pages(pages):
            return [page for page in pages if page["status"] != "excluded"
                    and (selected is None or page["url"] in selected)]

        def report(stage):
            pages = job_pages(self.repository.detail(org_id, source_id)["pages"])
            progress(stage, sum(page["status"] not in PAGE_WORK for page in pages), len(pages))

        while page := self.repository.next_page(org_id, source_id, source["url"], scope):
            try:
                self.process_page(org_id, source, page, crawler, report)
            except Exception as exc:
                error = safe_error_message(exc)
                logger.warning("Website page %s failed (%s)", page["id"], failure_kind(exc))
                optional_page = source["mode"] == "crawl" and page["url"] != source["url"]
                status = "skipped" if optional_page and isinstance(exc, ServiceError) and exc.status_code == 415 else "failed"
                self.repository.update_page(org_id, page["id"], status=status, error=error)
            report(None)

        pages = self.repository.detail(org_id, source_id)["pages"]
        status, source_error = self.result(pages)
        _, job_error = self.result(job_pages(pages))
        return status, source_error, job_error

    @staticmethod
    def result(pages):
        failed = [page for page in pages if page["status"] == "failed"]
        if not any(page["status"] == "ready" for page in pages):
            return "failed", failed[0]["error"] if failed else "No pages were indexed."
        if failed:
            unit = "page" if len(failed) == 1 else "pages"
            return "partial", f"{len(failed)} {unit} could not be indexed."
        return "ready", None

    def process_page(self, org_id, source, page, crawler, report):
        path = self.ingestion.website_file(page["id"])
        if page["title"] and path.is_file():
            content = path.read_bytes()
        else:
            self.repository.update_page(org_id, page["id"], status="fetching", error=None)
            report("fetching")
            if source["extractor"]:
                result = self.tools.scrape(org_id, source["extractor"], page["url"])
            else:
                result = crawler.scrape(page["url"], lambda: report("extracting"))
            if source["mode"] == "crawl":
                links = result.links
                if page["url"] == source["url"]:
                    report("fetching")
                    links = [*crawler.sitemap_links(), *links]
                self.repository.discover(org_id, source, links)
            page = {**page, "resolved_url": result.url, "title": result.title}
            self.repository.update_page(org_id, page["id"], resolved_url=result.url, title=result.title)
            content = result.markdown.encode("utf-8")
            if not content:
                raise ServiceError(422, "No readable text was found on this page.")
            if len(content) > self.ingestion.settings.max_file_size:
                raise ServiceError(413, "The extracted Markdown exceeds 2 MiB.")
            temporary = path.with_suffix(".tmp")
            try:
                temporary.write_bytes(content)
                temporary.replace(path)
            finally:
                temporary.unlink(missing_ok=True)
        self.repository.update_page(org_id, page["id"], status="indexing")
        chunks = self.ingestion.index_website_page(org_id, page, content, lambda stage, _: report(stage))
        self.repository.update_page(org_id, page["id"], status="ready", chunks=chunks, error=None)
