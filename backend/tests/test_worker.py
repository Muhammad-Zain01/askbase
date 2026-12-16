"""Real Celery recovery and overlap test. Use a dedicated, disposable Redis database."""
import os
import subprocess
import sys
from pathlib import Path
from threading import Event, Lock
from time import monotonic, sleep
from unittest import skipUnless
from unittest.mock import patch

from sqlalchemy import event

from support import AppTestCase, ProviderHandler, REDIS_URL

BROKER = os.environ.get("TEST_WORKER_REDIS_URL")


class IngestionFailureTests(AppTestCase):
    def test_job_history_is_bounded_and_query_count_is_independent_of_size(self):
        other = self.create_org("Other")
        statements = []

        def count(*args):
            statements.append(args[2])

        event.listen(self.services.engine, "before_cursor_execute", count)
        self.addCleanup(event.remove, self.services.engine, "before_cursor_execute", count)
        sizes = []
        for size in (0, 1, 100, 101):
            with self.database() as db:
                db.execute("""
                    insert into ingestion_jobs
                        (org_id, id, kind, target_id, title, status, completed, total, attempts, created_at, finished_at)
                    select %s, 'job-' || n, 'ingest_file', 'doc-' || n, 'example', 'failed', 0, 1, 1,
                           '2026-01-01T00:00:00Z', '2026-01-01T00:01:00Z'
                    from generate_series(1, %s) n on conflict do nothing
                """, (self.org_id, size))
            statements.clear()
            response = self.client.get(self.base + "/jobs?history_limit=100")
            self.assertEqual(response.status_code, 200)
            sizes.append(len(statements))
            ids = [row["id"] for row in response.json()]
            self.assertEqual(len(set(ids)), min(size, 100))
            self.assertEqual(ids, [row["id"] for row in self.client.get(self.base + "/jobs").json()])
        self.assertEqual(len(set(sizes)), 1, sizes)
        self.assertGreater(sizes[0], 0)
        self.assertEqual(self.client.get(self.base_of(other) + "/jobs").json(), [])
        self.assertEqual(self.provider.requests, [])

    def test_missing_key_stops_submission_and_identifies_the_embedding_connection(self):
        with self.database() as connection:
            connection.execute("DELETE FROM provider_credentials WHERE org_id = %s", (self.org_id,))
        response = self.upload()
        self.assertEqual(response.status_code, 503)
        self.assertIn("embedding", response.json()["detail"])
        self.assertIn("admin", response.json()["detail"])
        self.publish_ingestion.assert_not_called()
        self.assertEqual(self.provider.requests, [])

    def test_queue_outage_redacts_broker_and_requires_explicit_retry(self):
        self.publish_ingestion.side_effect = OSError("private-queue-sentinel")
        with self.assertLogs(level="WARNING") as logs:
            result = self.upload(execute=False)
        job_id = result.json()["job_id"]
        jobs = self.services.ingestion_jobs
        job = jobs.repository.get(self.org_id, job_id)
        self.assertEqual(job["status"], "failed")
        self.assertIn("Retry", job["error"])
        self.assertNotIn("private-queue-sentinel", str(logs.output) + job["error"])
        self.publish_ingestion.assert_called_once()
        self.publish_ingestion.side_effect = None
        jobs.retry(self.org_id, job_id)
        jobs.execute(self.org_id, job_id)
        self.assertEqual(jobs.repository.get(self.org_id, job_id)["status"], "completed")
        self.assertEqual(self.publish_ingestion.call_count, 2)


@skipUnless(BROKER and BROKER != REDIS_URL, "Set a separate TEST_WORKER_REDIS_URL for the worker process")
class WorkerTests(AppTestCase):
    def test_recovery_overlaps_organizations_and_serializes_one_organization(self):
        other = self.create_org("Other")
        jobs = [(org, self.upload(f"{n}.md", org_id=org, execute=False).json()["job_id"])
                for n, org in enumerate([self.org_id, self.org_id, other])]
        original = ProviderHandler.do_POST
        release, concurrent = Event(), Event()
        lock = Lock()
        arrivals = []

        def pause(handler):
            if handler.path.endswith("/embeddings"):
                with lock:
                    arrivals.append(handler.path)
                    if len(arrivals) == 2:
                        concurrent.set()
                release.wait(25)
            return original(handler)

        repository = self.services.ingestion_jobs.repository
        child = """
import os
import sys
from pathlib import Path
from dataclasses import replace
from app.core.config import Settings
from app.core.providers import PROVIDERS
from app.workers.worker import run_worker
PROVIDERS['openrouter'] = replace(PROVIDERS['openrouter'], url=sys.argv[4])
run_worker(Settings(database_url=os.environ["DATABASE_URL"], data_dir=Path(sys.argv[1]), redis_url=sys.argv[2], qdrant_url=sys.argv[3], worker_concurrency=3))
"""
        with patch.object(ProviderHandler, "do_POST", pause):
            worker = subprocess.Popen(
                [sys.executable, "-c", child, str(self.settings.data_dir), BROKER, self.settings.qdrant_url,
                 f"http://127.0.0.1:{self.provider.server_port}/api/v1"],
                env={**os.environ, "DATABASE_URL": self.settings.database_url},
                cwd=Path(__file__).resolve().parents[1],
            )
            try:
                self.assertTrue(concurrent.wait(25), "Two tenants should be able to embed concurrently")
                states = [repository.get(*job)["status"] for job in jobs]
                self.assertEqual(sorted(states[:2]), ["queued", "running"])
                self.assertEqual(states[2], "running")
                release.set()
                deadline = monotonic() + 20
                while monotonic() < deadline:
                    if all(repository.get(*job)["status"] == "completed" for job in jobs):
                        break
                    sleep(0.1)
                self.assertEqual([repository.get(*job)["status"] for job in jobs], ["completed"] * 3)
                self.assertEqual(len(arrivals), 3)
            finally:
                release.set()
                worker.terminate()
                try:
                    worker.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    worker.kill()
                    worker.wait()
                    raise
            self.assertEqual(worker.returncode, 0)
