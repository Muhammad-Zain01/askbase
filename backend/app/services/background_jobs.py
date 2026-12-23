"""Shared durable queue lifecycle. Domain repositories own atomic status transitions."""
import logging
from threading import Event

from kombu.exceptions import OperationalError

logger = logging.getLogger(__name__)


class BackgroundJobs:
    def __init__(self, repository, publish, queue_name):
        self.repository = repository
        self.publish = publish
        self.queue_name = queue_name
        self.stop_event = Event()

    def dispatch(self, org_id, job_id):
        try:
            self.publish(org_id, job_id)
        except (OperationalError, OSError):
            logger.warning("Could not publish %s job %s", self.queue_name, job_id)
            self.repository.fail_queued(
                org_id, job_id, f"Could not reach the {self.queue_name} queue. Retry this job when Redis is available."
            )

    def recover(self, org_id):
        self.repository.recover(org_id)
        self.dispatch_queued(org_id)

    def dispatch_queued(self, org_id):
        for job_id in self.repository.queued_ids(org_id):
            self.dispatch(org_id, job_id)

    def execute(self, org_id, job_id):
        job = self.repository.claim(org_id, job_id)
        if job is not None:
            self.process(job)
