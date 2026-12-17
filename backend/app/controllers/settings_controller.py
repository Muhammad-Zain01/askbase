from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.settings_service import SettingsService


class SettingsController:
    def __init__(self, service: SettingsService, jobs: IngestionJobsService):
        self.service = service
        self.jobs = jobs

    def get(self, org_id):
        return self.service.get(org_id)

    def test(self, org_id, body):
        self.service.test(body, org_id)

    def update(self, org_id, body):
        saved, job_id = self.service.update(org_id, body)
        if job_id:
            self.jobs.dispatch(org_id, job_id)
        return saved
