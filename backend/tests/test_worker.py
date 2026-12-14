"""Real Celery recovery and overlap test. Use a dedicated, disposable Redis database."""
import os
import subprocess
import sys
from pathlib import Path
from threading import Event, Lock
from time import monotonic, sleep
from unittest import skipUnless
from unittest.mock import patch

from support import AppTestCase, ProviderHandler, REDIS_URL

BROKER = os.environ.get("TEST_WORKER_REDIS_URL")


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

        repository = self.app.state.jobs_controller.ingestion.repository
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
