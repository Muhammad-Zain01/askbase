from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.source_service import SourceService


class SourceController:
    def __init__(self, service: SourceService, jobs: IngestionJobsService):
        self.service = service
        self.jobs = jobs

    def extractor(self, org_id):
        return self.service.tools.extractor(org_id)

    def list(self, org_id):
        return self.service.list(org_id)

    def detail(self, org_id, source_id):
        return self.service.detail(org_id, source_id)

    def page_content(self, org_id: str, source_id: str, page_id: str) -> dict[str, str | None]:
        return {"markdown": self.service.page_content(org_id, source_id, page_id)}

    def add(self, org_id, body):
        return self.jobs.add_websites(org_id, body)

    def start_discovery(self, org_id, body):
        return self.jobs.start_discovery(org_id, body)

    def discovery(self, org_id, discovery_id):
        return self.jobs.discovery(org_id, discovery_id)

    def retry(self, org_id, source_id):
        self.jobs.retry_website(org_id, source_id)

    def delete(self, org_id, source_id, page_id=None):
        self.service.delete(org_id, source_id, page_id)
