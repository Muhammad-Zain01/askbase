"""Run the ingestion and evaluation consumer independently of the web server."""
import logging
import os
from functools import partial
from pathlib import Path

from celery.signals import worker_ready
from kombu.exceptions import OperationalError
from qdrant_client import QdrantClient

from app.core.config import Settings
from app.core.process_lock import ProcessLock
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.document_repository import DocumentRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.release_repository import ReleaseRepository
from app.repositories.settings_repository import SettingsRepository
from app.repositories.source_repository import SourceRepository
from app.repositories.vector_repository import VectorRepository
from app.services.document_service import DocumentService
from app.services.evaluation_service import EvaluationService
from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.ingestion_service import IngestionService
from app.services.model_service import ModelService
from app.services.rag_service import RagService
from app.services.release_service import ReleaseService
from app.services.ragas_service import RagasService
from app.services.settings_service import SettingsService
from app.services.source_service import SourceService
from app.workers.celery_queue import (
    EVALUATION_QUEUE, EVALUATION_TASK, INGESTION_QUEUE, INGESTION_TASK, create_celery, publish_evaluation, publish_ingestion,
)

logger = logging.getLogger(__name__)


def run_worker(settings: Settings) -> None:
    owner_lock = ProcessLock(settings.data_dir / "evaluation-worker.lock")
    if not owner_lock.acquire(blocking=False):
        raise SystemExit("A Celery worker already owns this data directory.")
    try:
        consume_jobs(settings)
    finally:
        owner_lock.release()


def consume_jobs(settings: Settings) -> None:
    celery = create_celery(settings.redis_url)
    publish = partial(publish_evaluation, celery)
    documents = DocumentRepository(settings.data_dir / "rag.sqlite3")
    qdrant = QdrantClient(url=settings.qdrant_url, timeout=5, check_compatibility=False)
    try:
        pipelines = SettingsService(SettingsRepository(documents.engine), AssistantRepository(documents.engine), settings)
        models = ModelService(settings, pipelines.providers)
        jobs = EvaluationRepository(documents.engine)
        vectors = VectorRepository(qdrant, settings.data_dir, settings.max_chunks)
        job_records = IngestionJobRepository(documents.engine)
        releases = ReleaseService(ReleaseRepository(documents.engine), vectors, pipelines, job_records,
                                  settings.release_retention)
        rag = RagService(models, vectors, releases)
        ingestion = IngestionService(DocumentService(settings), models, vectors, documents, settings, pipelines)
        ingestion_jobs = IngestionJobsService(
            job_records, ingestion, SourceService(SourceRepository(documents.engine), ingestion, rag.tools),
            partial(publish_ingestion, celery),
        )
        organizations = OrganizationRepository(documents.engine)
        celery.task(name=INGESTION_TASK, acks_late=True)(ingestion_jobs.execute)
        evaluations = EvaluationService(jobs, documents, rag, RagasService(pipelines.providers), releases, publish)

        @celery.task(name=EVALUATION_TASK, acks_late=True)
        def execute(org_id: str, job_id: str) -> None:
            job = jobs.claim(org_id, job_id)
            if job is not None:
                evaluations.process(job)

        def recover_queue(sender, **kwargs):
            if sender.app is not celery:
                return
            # Only the worker treats a running row as interrupted. API reloads leave it alone.
            for org_id in organizations.ids():
                jobs.recover(org_id)
                documents.recover_interrupted(org_id)
                ingestion_jobs.repository.recover(org_id)
                for job_id in ingestion_jobs.repository.queued_ids(org_id):
                    ingestion_jobs.dispatch(org_id, job_id)
                for job_id in jobs.queued_ids(org_id):
                    try:
                        publish(org_id, job_id)
                    except (OperationalError, OSError):
                        logger.warning("Could not republish queued evaluation %s", job_id)
                        jobs.fail_queued(org_id, job_id, "Could not reach the evaluation queue. Try again when Redis is available.")

            # A solo worker cannot answer a ping while processing a long job.
            if os.getenv("ASKBASE_WORKER_HEALTH") == "1":
                Path("/run/askbase/ready").touch()

        worker_ready.connect(recover_queue, weak=False)
        try:
            celery.worker_main([
                "worker", "--pool=solo", "--concurrency=1", "--loglevel=INFO", "--queues",
                f"{EVALUATION_QUEUE},{INGESTION_QUEUE}",
            ])
        finally:
            worker_ready.disconnect(recover_queue)
            rag.tools.limiter.close()
    finally:
        documents.close()
        qdrant.close()
        celery.close()


if __name__ == "__main__":
    run_worker(Settings.from_env())
