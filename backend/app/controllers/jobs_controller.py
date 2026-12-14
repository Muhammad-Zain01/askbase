from app.repositories.ingestion_job_repository import ACTIVE
from app.services.evaluation_service import EvaluationService
from app.services.ingestion_jobs_service import IngestionJobsService


class JobsController:
    def __init__(self, ingestion: IngestionJobsService, evaluations: EvaluationService):
        self.ingestion = ingestion
        self.evaluations = evaluations

    def overview(self, org_id, history_limit):
        jobs = self.ingestion.repository.overview(org_id, history_limit) + self.evaluations.job_overview(org_id, history_limit)
        jobs.sort(key=lambda job: (job["finished_at"] or job["created_at"], job["id"]), reverse=True)
        active = [job for job in jobs if job["status"] in ACTIVE]
        active.sort(key=lambda job: job["status"] == "queued")
        history = [job for job in jobs if job["status"] not in ACTIVE][:history_limit]
        return active + history

    def retry(self, org_id, job_id):
        if self.ingestion.repository.get(org_id, job_id) is not None:
            job = self.ingestion.retry(org_id, job_id)
            return {k: v for k, v in job.items() if k not in ("details", "org_id")}
        job = self.evaluations.retry(org_id, job_id)
        return {k: v for k, v in job.items() if k != "org_id"}
