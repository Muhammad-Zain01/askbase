from app.repositories.ingestion_job_repository import ACTIVE


class JobsController:
    def __init__(self, ingestion, evaluations):
        self.ingestion = ingestion
        self.evaluations = evaluations

    def overview(self, history_limit):
        jobs = self.ingestion.repository.overview(history_limit) + self.evaluations.job_overview(history_limit)
        jobs.sort(key=lambda job: (job["finished_at"] or job["created_at"], job["id"]), reverse=True)
        active = [job for job in jobs if job["status"] in ACTIVE]
        active.sort(key=lambda job: job["status"] == "queued")
        history = [job for job in jobs if job["status"] not in ACTIVE][:history_limit]
        return active + history

    def retry(self, job_id):
        if self.ingestion.repository.get(job_id) is not None:
            return self.ingestion.retry(job_id)
        return self.evaluations.retry(job_id)
