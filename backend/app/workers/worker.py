"""Run the ingestion and evaluation consumer independently of the web server."""
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from threading import Event, Thread

from celery.signals import worker_ready, worker_shutting_down
from sqlalchemy.exc import SQLAlchemyError

from app.composition import Services, shared_services
from app.core.config import Settings
from app.core.process_lock import OrgLocks, ProcessLock
from app.schemas.channels import MAILBOXES
from app.workers.celery_queue import (
    CHANNEL_QUEUE, CHANNEL_TASK, EVALUATION_QUEUE, EVALUATION_TASK, INGESTION_QUEUE, INGESTION_TASK,
)


MAINTENANCE_SECONDS = 15 * 60
MAILBOX_SECONDS = 60


def maintain_usage(services: Services, stopped: Event) -> None:
    """Run independently of task delivery, including when no jobs are queued."""
    while not stopped.is_set():
        try:
            for org_id in services.organization_records.ids():
                if stopped.is_set():
                    return
                try:
                    services.usage.repository.maintain(org_id, datetime.now(timezone.utc))
                    services.tools.connectors.expire_previews(org_id)
                except SQLAlchemyError:
                    logging.warning("Usage cleanup failed for an organization. Will retry.")
        except SQLAlchemyError:
            logging.warning("Usage cleanup could not read organizations. Will retry.")
        stopped.wait(MAINTENANCE_SECONDS)


def poll_mailboxes(services: Services, lock_for, stopped: Event, seconds: float = MAILBOX_SECONDS) -> None:
    """Checks every connected, enabled mailbox channel about once a minute. Each check holds the organization's
    `channels` lock, so it never overlaps another check or a reply for the same organization; a busy organization is
    simply checked on the next round. AskBase only connects out, so this needs no public address."""
    while not stopped.is_set():
        try:
            for kind in MAILBOXES:
                for org_id, channel_id in services.channels.mailboxes(kind):
                    if stopped.is_set():
                        return
                    lock = lock_for(org_id)
                    if not lock.acquire(blocking=False):
                        continue
                    try:
                        services.channels.check_mailbox(org_id, channel_id)
                    except Exception as error:
                        logging.warning("A mailbox check failed (%s). Will retry.", type(error).__name__)
                    finally:
                        lock.release()
        except Exception as error:  # One organization's failure must not stop the thread for everyone.
            logging.warning("Mailbox polling failed (%s). Will retry.", type(error).__name__)
        stopped.wait(seconds)


def run_worker(settings: Settings) -> None:
    owner_lock = ProcessLock(settings.data_dir / "evaluation-worker.lock")
    if not owner_lock.acquire(blocking=False):
        raise SystemExit("A Celery worker already owns this data directory.")
    try:
        consume_jobs(settings)
    finally:
        owner_lock.release()


def consume_jobs(settings: Settings) -> None:
    with shared_services(settings) as services:
        celery = services.queue
        # Replies to people wait on their own lock, so a long ingestion for the organization never delays them.
        locks = {"background": OrgLocks(settings.data_dir / "locks", "background"),
                 "channels": OrgLocks(settings.data_dir / "locks", "channels")}
        queues = {INGESTION_TASK: services.ingestion_jobs, EVALUATION_TASK: services.evaluations,
                  CHANNEL_TASK: services.channel_deliveries}

        def register(name, service):
            work = locks["channels" if name == CHANNEL_TASK else "background"]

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
            for org_id in services.organization_records.ids():
                services.documents.recover_interrupted(org_id)
                for service in queues.values():
                    service.recover(org_id)

            if os.getenv("ASKBASE_WORKER_HEALTH") == "1":
                Path("/run/askbase/ready").touch()

        worker_shutting_down.connect(shutdown, weak=False)
        worker_ready.connect(recover_queue, weak=False)
        stopped = Event()
        maintenance = Thread(target=maintain_usage, args=(services, stopped), name="usage-maintenance")
        maintenance.start()
        mailboxes = Thread(target=poll_mailboxes, args=(services, locks["channels"], stopped), name="mailbox-checks")
        mailboxes.start()
        try:
            celery.worker_main([
                "worker", "--pool=threads", f"--concurrency={settings.worker_concurrency}", "--loglevel=INFO", "--queues",
                f"{EVALUATION_QUEUE},{INGESTION_QUEUE},{CHANNEL_QUEUE}",
            ])
        finally:
            stopped.set()
            maintenance.join()
            mailboxes.join()
            worker_ready.disconnect(recover_queue)
            worker_shutting_down.disconnect(shutdown)


if __name__ == "__main__":
    run_worker(Settings.from_env())
