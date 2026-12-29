"""Run the ingestion and evaluation consumer independently of the web server."""
import logging
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from threading import Event, Thread
from time import monotonic

from celery.signals import worker_ready, worker_shutting_down
from sqlalchemy.exc import SQLAlchemyError

from app.composition import Services, shared_services
from app.core.config import Settings
from app.core.process_lock import OrgLocks, ProcessLock
from app.repositories.channel_repository import DeliveryBusy
from app.workers.celery_queue import (
    CHANNEL_QUEUE, CHANNEL_TASK, EVALUATION_QUEUE, EVALUATION_TASK, INGESTION_QUEUE, INGESTION_TASK,
)


MAINTENANCE_SECONDS = 15 * 60
MAILBOX_SECONDS = 60
# How often to look for chat channels to check, how long one that failed is left alone, and how many are read at once.
CHAT_SECONDS = 2
CHAT_RETRY_SECONDS = 30
CHAT_CHECKS = 8


def maintain(services: Services, stopped: Event) -> None:
    """Run independently of task delivery, including when no jobs are queued."""
    while not stopped.is_set():
        try:
            for org_id in services.organization_records.ids():
                if stopped.is_set():
                    return
                try:
                    services.usage.repository.maintain(org_id, datetime.now(timezone.utc))
                    services.checkpoints.purge(org_id)
                    services.key_actions.purge(org_id)
                except SQLAlchemyError:
                    logging.warning("Cleanup failed for an organization. Will retry.")
        except SQLAlchemyError:
            logging.warning("Cleanup could not read organizations. Will retry.")
        stopped.wait(MAINTENANCE_SECONDS)


def poll_mailboxes(services: Services, lock_for, stopped: Event, seconds: float = MAILBOX_SECONDS) -> None:
    """Checks every connected, enabled Gmail channel about once a minute. Each check holds the organization's
    `channels` lock, so it never overlaps another check for the same organization; a busy organization is simply
    checked on the next round. AskBase only connects out, so this needs no public address."""
    while not stopped.is_set():
        try:
            for org_id, channel_id in services.channels.polled("gmail"):
                if stopped.is_set():
                    return
                lock = lock_for(org_id)
                if not lock.acquire(blocking=False):
                    continue
                try:
                    services.channels.check(org_id, channel_id)
                except Exception as error:
                    logging.warning("A mailbox check failed (%s). Will retry.", type(error).__name__)
                finally:
                    lock.release()
        except Exception as error:  # One organization's failure must not stop the thread for everyone.
            logging.warning("Mailbox polling failed (%s). Will retry.", type(error).__name__)
        stopped.wait(seconds)


def poll_chats(services: Services, stopped: Event, seconds: float = CHAT_SECONDS,
               retry: float = CHAT_RETRY_SECONDS) -> None:
    """Reads every connected, enabled Telegram channel all the time: Telegram holds each check open until a message
    arrives or a few seconds pass. A channel has one check at a time, and a failed one waits before the next. The
    unique event id is what keeps a message from being stored twice."""
    checking: set[str] = set()
    waiting: dict[str, float] = {}

    def check(org_id: str, channel_id: str) -> None:
        read = None
        try:
            read = services.channels.check(org_id, channel_id)
        except Exception as error:
            logging.warning("A chat check failed (%s). Will retry.", type(error).__name__)
        finally:
            if read is None:
                waiting[channel_id] = monotonic() + retry
            checking.discard(channel_id)

    with ThreadPoolExecutor(CHAT_CHECKS, "chat-check") as pool:
        while not stopped.is_set():
            try:
                for org_id, channel_id in services.channels.polled("telegram"):
                    if channel_id not in checking and waiting.get(channel_id, 0) <= monotonic():
                        waiting.pop(channel_id, None)
                        checking.add(channel_id)
                        pool.submit(check, org_id, channel_id)
            except Exception as error:  # A database failure must not stop the thread for everyone.
                logging.warning("Chat polling failed (%s). Will retry.", type(error).__name__)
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
        # Mailbox checks have their own lock, so a long ingestion for the organization never delays them.
        background = OrgLocks(settings.data_dir / "locks", "background")
        mailbox_locks = OrgLocks(settings.data_dir / "locks", "channels")
        jobs = {INGESTION_TASK: services.ingestion_jobs, EVALUATION_TASK: services.evaluations}
        deliveries = services.channel_deliveries
        queues = {**jobs, CHANNEL_TASK: deliveries}

        def register(name, service):
            @celery.task(name=name, bind=True, acks_late=True, max_retries=None)
            def execute(task, org_id: str, job_id: str):
                # Defer busy organizations in the broker instead of occupying a thread.
                lock = background(org_id)
                if service.stop_event.is_set() or not lock.acquire(blocking=False):
                    raise task.retry(countdown=2)
                try:
                    service.execute(org_id, job_id)
                finally:
                    lock.release()

        for name, service in jobs.items():
            register(name, service)

        @celery.task(name=CHANNEL_TASK, bind=True, acks_late=True, max_retries=None)
        def deliver(task, org_id: str, job_id: str):
            # Several people are answered at once. The claim in the database decides whose turn it is.
            if deliveries.stop_event.is_set():
                raise task.retry(countdown=2)
            try:
                deliveries.execute(org_id, job_id)
            except DeliveryBusy:
                raise task.retry(countdown=2) from None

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
        maintenance = Thread(target=maintain, args=(services, stopped), name="maintenance")
        maintenance.start()
        mailboxes = Thread(target=poll_mailboxes, args=(services, mailbox_locks, stopped), name="mailbox-checks")
        mailboxes.start()
        chats = Thread(target=poll_chats, args=(services, stopped), name="chat-checks")
        chats.start()
        try:
            celery.worker_main([
                "worker", "--pool=threads", f"--concurrency={settings.worker_concurrency}", "--loglevel=INFO", "--queues",
                f"{EVALUATION_QUEUE},{INGESTION_QUEUE},{CHANNEL_QUEUE}",
            ])
        finally:
            stopped.set()
            maintenance.join()
            mailboxes.join()
            chats.join()
            worker_ready.disconnect(recover_queue)
            worker_shutting_down.disconnect(shutdown)


if __name__ == "__main__":
    run_worker(Settings.from_env())
