"""Run the ingestion and evaluation consumer independently of the web server."""
import os
from functools import partial
from pathlib import Path

from celery.signals import worker_ready, worker_shutting_down
from qdrant_client import QdrantClient

from app.core.config import Settings
from app.core.process_lock import OrgLocks, ProcessLock
from app.composition import build_services
from app.db.database import application_engine
from app.repositories.document_repository import DocumentRepository
from app.repositories.organization_repository import OrganizationRepository
from app.workers.celery_queue import (
    EVALUATION_QUEUE, EVALUATION_TASK, INGESTION_QUEUE, INGESTION_TASK, create_celery, publish_evaluation, publish_ingestion,
)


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
    documents = DocumentRepository(application_engine(settings.database_url))
    qdrant = QdrantClient(url=settings.qdrant_url, timeout=5, check_compatibility=False)
    try:
        services = build_services(settings, documents, qdrant, partial(publish_ingestion, celery), publish)
        organizations = OrganizationRepository(documents.engine)
        work = OrgLocks(settings.data_dir / "locks", "background")
        queues = {INGESTION_TASK: services.ingestion_jobs, EVALUATION_TASK: services.evaluations}

        def register(name, service):
            @celery.task(name=name, bind=True, acks_late=True, max_retries=None)
            def execute(task, org_id: str, job_id: str):
                # Defer busy organizations in the broker instead of occupying a thread.
                lock = work(org_id)
                if service.stop_event.is_set() or not lock.acquire(blocking=False):
                    raise task.retry(countdown=2)
                try:
                    service.execute(org_id, job_id)
                finally:
                    lock.release()

        for name, service in queues.items():
            register(name, service)

        def shutdown(**kwargs):
            for service in queues.values():
                service.stop_event.set()

        def recover_queue(sender, **kwargs):
            if sender.app is not celery:
                return
            for org_id in organizations.ids():
                documents.recover_interrupted(org_id)
                for service in queues.values():
                    service.recover(org_id)

            if os.getenv("ASKBASE_WORKER_HEALTH") == "1":
                Path("/run/askbase/ready").touch()

        worker_shutting_down.connect(shutdown, weak=False)
        worker_ready.connect(recover_queue, weak=False)
        try:
            celery.worker_main([
                "worker", "--pool=threads", f"--concurrency={settings.worker_concurrency}", "--loglevel=INFO", "--queues",
                f"{EVALUATION_QUEUE},{INGESTION_QUEUE}",
            ])
        finally:
            worker_ready.disconnect(recover_queue)
            worker_shutting_down.disconnect(shutdown)
            services.rag.tools.limiter.close()
    finally:
        documents.close()
        qdrant.close()
        celery.close()


if __name__ == "__main__":
    run_worker(Settings.from_env())
