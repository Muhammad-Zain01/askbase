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

from channel_fixture import inbound
from support import AppTestCase, ProviderHandler, REDIS_URL
from test_channels import DeliveryCase
from app.repositories.channel_repository import UNKNOWN_OUTCOME
from tests.version_names import named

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
            connection.execute("UPDATE provider_credentials SET encrypted_key='' WHERE org_id = %s", (self.org_id,))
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
        version, concurrent = Event(), Event()
        lock = Lock()
        arrivals = []

        def pause(handler):
            if handler.path.endswith("/embeddings"):
                with lock:
                    arrivals.append(handler.path)
                    if len(arrivals) == 2:
                        concurrent.set()
                version.wait(25)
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
                version.set()
                deadline = monotonic() + 20
                while monotonic() < deadline:
                    if all(repository.get(*job)["status"] == "completed" for job in jobs):
                        break
                    sleep(0.1)
                self.assertEqual([repository.get(*job)["status"] for job in jobs], ["completed"] * 3)
                self.assertEqual(len(arrivals), 3)
            finally:
                version.set()
                worker.terminate()
                try:
                    worker.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    worker.kill()
                    worker.wait()
                    raise
            self.assertEqual(worker.returncode, 0)

    def test_interrupted_paid_send_recovers_without_replay(self):
        from dataclasses import replace
        from decimal import Decimal
        from multiprocessing import get_context

        from app.schemas.usage import Charge, Quantities
        from workspace import running_worker

        config = replace(self.settings, redis_url=BROKER)
        provider = f"http://127.0.0.1:{self.provider.server_port}/api/v1"
        job = self.upload(execute=False).json()["job_id"]
        context = get_context("spawn")
        blocked = context.Event()
        child = context.Process(target=interrupt_after_embedding, args=(config, provider, blocked))
        child.start()
        try:
            assert blocked.wait(30)
        finally:
            child.kill()
            child.join(10)
        assert not child.is_alive()
        with self.database() as db:
            identifier, = db.execute("""
                update usage_attempts set started_at=now()-interval '1 hour'
                where org_id=%s and job_id=%s and operation='embed_document' and status='pending' returning id
            """, (self.org_id, job)).fetchone()
        repo = self.services.usage.repository
        with running_worker(config, provider, "E5-C"):
            deadline = monotonic() + 10
            while monotonic() < deadline:
                if (repo.get(self.org_id, identifier).status != "pending"
                        and self.services.ingestion_jobs.repository.get(self.org_id, job)["status"] != "running"):
                    break
                sleep(0.1)
            assert repo.get(self.org_id, identifier).status == "uncertain"
            assert self.services.ingestion_jobs.repository.get(self.org_id, job)["status"] == "failed"
            receipt = Charge(basis="reported", amount=Decimal("0.003"), source="provider",
                             currency="credits", revision="usage.cost")
            for expected in (True, False):
                assert repo.finish(self.org_id, identifier, "completed", Quantities(input_tokens=10), receipt) is expected
        assert repo.get(self.org_id, identifier).amount == Decimal("0.003")
        assert len(self.provider.requests) == 1

    def test_worker_uses_split_models_in_published_evaluation(self):
        from dataclasses import replace
        from contextlib import closing
        from functools import partial
        from app.workers.celery_queue import create_celery, publish_evaluation
        from native_fixture import NATIVE_MODELS
        from workspace import running_worker

        def wait_for(check):
            deadline = monotonic() + 25
            while not check():
                assert monotonic() < deadline
                sleep(.1)

        self.provider.mode = "ok"
        self.provider.native_requests = []
        path = self.base + "/settings"
        assert self.client.patch(path, json={
            "provider": "openai", "api_key": "direct", "chat_model": "openai/gpt-5-mini",
            "embedding_provider": "openai", "embedding_slot": "primary"}).status_code == 200
        jobs = self.services.ingestion_jobs
        job, = jobs.repository.queued_ids(self.org_id)
        jobs.execute(self.org_id, job)
        from tests.usage_fixture import structured_reply
        self.provider.structured = structured_reply
        self.addCleanup(delattr, self.provider, "structured")
        defaults = self.base + "/evaluations/settings"
        grading = dict(self.client.get(defaults).json(), judge_provider="openai",
                       judge_model="openai/gpt-5-mini", metrics=["context_precision"], retries=0)
        assert self.client.patch(defaults, json=grading).status_code == 200
        document = self.upload(execute=False).json()["document_id"]
        config = replace(self.settings, redis_url=BROKER)
        url = f"http://127.0.0.1:{self.provider.server_port}/api/v1"
        queue = self.enterContext(closing(create_celery(BROKER)))
        self.enterContext(patch.object(self.services.evaluations, "publish", partial(publish_evaluation, queue)))
        with running_worker(config, url, "E7-OpenAI"):
            wait_for(lambda: self.client.get(self.base + "/documents").json()[0]["status"] == "ready")
            cases = self.base + "/evaluations/cases"
            assert self.client.post(cases, json=dict(
                document_id=document, question="How long?", reference_answer="30 days.", kind="answer",
                evidence=[dict(text="Returns are accepted within 30 days.", page=None, chunk=1)],
                review_status="approved")).status_code == 201
            assert self.provider.requests[0][1]["model"] == "text-embedding-3-small"
            for index, name in enumerate(("openai", "anthropic", "gemini"), start=1):
                if name != "openai":
                    assert self.client.patch(path, json={
                        "provider": name, "api_key": name + "-fixture", "chat_model": NATIVE_MODELS[name],
                    }).status_code == 200
                assert self.client.post(self.base + "/versions", json=named()).json()["number"] == index
                runs = self.base + "/evaluations/runs"
                queued = self.client.post(runs, json={"target": "latest", "document_id": document}).json()
                run = runs + "/" + queued["run_id"]
                wait_for(lambda: self.client.get(run).json()["status"] in ("completed", "failed"))
                report = self.client.get(run).json()
                assert report["status"] == "completed"
                assert report["config"]["rag"]["provider"] == name
                assert report["config"]["judge_provider"] == "openai"
                assert self.provider.requests[-1][1]["model"] == "gpt-5-mini"
                assert report["config"]["rag"]["embedding_profile"]["provider"] == "openai"
        assert [name for name, _ in self.provider.native_requests] == ["anthropic"] * 2 + ["gemini"] * 2

    def test_interrupted_rebuild_resumes_only_latest_profile_while_live_answers(self):
        from dataclasses import replace
        from multiprocessing import get_context

        from support import chat_result
        from workspace import running_worker

        self.upload()
        self.upload("second.md", b"Another policy.")
        assert self.client.post(self.base + "/versions", json=named()).status_code == 201
        path = self.base + "/settings"
        self.publish_ingestion.reset_mock()
        assert self.client.patch(path, json={"provider": "openai", "api_key": "direct"}).status_code == 200
        self.publish_ingestion.assert_not_called()
        assert self.client.patch(path, json={"chunk_size": 450, "chunk_overlap": 20,
                                            "embedding_provider": "openai", "embedding_slot": "primary"}).status_code == 200
        repo = self.services.ingestion_jobs.repository
        job, = repo.queued_ids(self.org_id)
        config = replace(self.settings, redis_url=BROKER)
        provider = f"http://127.0.0.1:{self.provider.server_port}/api/v1"
        context = get_context("spawn")
        blocked = context.Event()
        child = context.Process(target=interrupt_rebuild, args=(config, provider, blocked))

        def live():
            reply = chat_result(self.client.post(self.base + "/chat", json={"question": "How long?", "target": "latest"}))
            assert "30 days" in reply["answer"]
            assert self.provider.credentials[-3:] == ["Bearer test-only"] * 3

        child.start()
        try:
            assert blocked.wait(30)
            assert self.client.post(self.base + "/versions", json=named()).status_code == 409
            live()
            assert self.client.patch(path, json={"chunk_size": 550}).status_code == 200
            self.publish_ingestion.assert_called_once()
        finally:
            child.kill()
            child.join(10)
        assert not child.is_alive()
        live()
        assert self.client.post(self.base + "/versions", json=named()).status_code == 409
        with running_worker(config, provider, "E6-C"):
            deadline = monotonic() + 15
            while repo.get(self.org_id, job)["status"] != "completed":
                assert monotonic() < deadline
                sleep(0.1)
            assert repo.get(self.org_id, job)["attempts"] == 2
            assert not repo.queued_ids(self.org_id)
        assert self.provider.credentials.count("Bearer direct") == 3
        live()
        passages = self.services.vectors.passages(self.org_id, "draft")
        assert [p["chunk_size"] for p in passages] == [550, 550]
        assert self.client.post(self.base + "/versions", json=named()).json()["point_count"] == 2


def interrupt_rebuild(config, provider, blocked):
    from app.services.ingestion_jobs_service import IngestionJobsService
    from app.workers.worker import run_worker
    from workspace import configure_provider

    configure_provider(provider)
    original = IngestionJobsService.reindex_document

    def pause(*args):
        original(*args)
        blocked.set()
        Event().wait(60)

    with patch.object(IngestionJobsService, "reindex_document", pause):
        run_worker(config)


def interrupt_after_embedding(config, provider, blocked):
    from app.repositories.usage_repository import UsageRepository
    from app.workers.worker import run_worker
    from workspace import configure_provider

    configure_provider(provider)
    finish = UsageRepository.finish

    def pause(repo, org, identifier, status, quantities, charge):
        if quantities.input_tokens is not None:
            blocked.set()
            Event().wait(60)
        return finish(repo, org, identifier, status, quantities, charge)

    with patch.object(UsageRepository, "finish", pause):
        run_worker(config)


class ProcessAdapter:
    """The fake adapter inside a worker process. It tells the test when a reply starts, can hold it there, and leaves a
    marker file for every attempt, so the test sees what another process sent."""

    def __init__(self, folder, begun=None, hold=False):
        self.folder, self.begun, self.hold = Path(folder), begun, hold

    def send(self, credentials, thread_key, text, reply=None):
        (self.folder / f"attempt-{os.getpid()}").touch()
        if self.begun is not None:
            self.begun.set()
        if self.hold:
            Event().wait(60)


def worker_with_adapter(config, provider, folder, begun, hold, block_ingestion):
    from app.services.ingestion_service import IngestionService
    from app.workers.worker import run_worker
    from workspace import configure_provider

    configure_provider(provider)

    def pause(*args, **kwargs):
        begun.set()
        Event().wait(60)

    with (patch("app.composition.channel_adapters", lambda: {"slack": ProcessAdapter(folder, begun, hold)}),
          patch.object(IngestionService, "index_upload", pause) if block_ingestion
          else patch.object(IngestionService, "index_upload", IngestionService.index_upload)):
        run_worker(config)


def worker_that_stalls(config, provider, folder):
    """A worker whose answers begin and never end, so it can be killed in the middle of several."""
    from app.services.visitor_service import VisitorService

    def begin(*args, **options):
        (Path(folder) / f"begun-{options['delivery_id']}").touch()
        Event().wait(60)

    with patch.object(VisitorService, "answer", begin):
        worker_with_adapter(config, provider, folder, None, False, False)


@skipUnless(BROKER and BROKER != REDIS_URL, "Set a separate TEST_WORKER_REDIS_URL for the worker process")
class DeliveryWorkerTests(DeliveryCase):
    def start(self, config, provider, begun, *, hold=False, block_ingestion=False):
        from multiprocessing import get_context

        folder = Path(self.storage.name)
        child = get_context("spawn").Process(target=worker_with_adapter,
                                             args=(config, provider, folder, begun, hold, block_ingestion))
        child.start()
        self.addCleanup(lambda: (child.kill(), child.join(10)))
        return child

    def wait_for(self, check, message):
        deadline = monotonic() + 25
        while not check():
            self.assertLess(monotonic(), deadline, message)
            sleep(0.1)

    def setUp(self):
        from contextlib import closing
        from dataclasses import replace
        from functools import partial

        from app.workers.celery_queue import create_celery, publish_delivery

        super().setUp()
        self.config = replace(self.settings, redis_url=BROKER)
        self.provider_url = f"http://127.0.0.1:{self.provider.server_port}/api/v1"
        self.queue = self.enterContext(closing(create_celery(BROKER)))
        self.publish = partial(publish_delivery, self.queue)

    def attempts(self):
        return sorted(path.name for path in Path(self.storage.name).glob("attempt-*"))

    def test_a_reply_is_sent_once_while_an_ingestion_holds_the_organization(self):
        from multiprocessing import get_context

        job = self.upload("second.md", b"Refunds take 5 days.", execute=False).json()["job_id"]
        delivery_id = self.receive()
        begun = get_context("spawn").Event()
        self.start(self.config, self.provider_url, begun, block_ingestion=True)
        self.assertTrue(begun.wait(30), "the ingestion is holding the organization")
        repository = self.services.ingestion_jobs.repository
        self.assertEqual(repository.get(self.org_id, job)["status"], "running")
        self.publish(self.org_id, delivery_id)
        self.publish(self.org_id, delivery_id)  # a duplicate task
        self.wait_for(lambda: self.delivery(delivery_id)[0] == "sent", "the delivery waited for the ingestion")
        self.assertEqual(repository.get(self.org_id, job)["status"], "running")
        sleep(1)
        self.assertEqual((len(self.attempts()), self.count("visitor_exchanges")), (1, 1))
        self.assertEqual(len(self.model_calls()), 1)

    def test_a_worker_killed_with_four_answers_running_answers_each_once_after_a_restart(self):
        from dataclasses import replace
        from multiprocessing import get_context

        config, folder = replace(self.config, worker_concurrency=8), Path(self.storage.name)
        for number in range(5):
            self.receive(inbound(f"E{number}", thread=f"T{number}"))
        first = get_context("spawn").Process(target=worker_that_stalls, args=(config, self.provider_url, folder))
        first.start()
        self.addCleanup(lambda: (first.kill(), first.join(10)))
        begun = lambda: len(list(folder.glob("begun-*")))
        self.wait_for(lambda: begun() == 4, "four answers did not begin")
        sleep(1)
        self.assertEqual(begun(), 4, "the fifth waits for its share")
        first.kill()
        first.join(10)
        unused = get_context("spawn").Event()
        self.start(config, self.provider_url, unused)
        finished = lambda: self.query("select status, count(*) from channel_deliveries group by status")
        self.wait_for(lambda: finished() == [("sent", 5)], "not every message was answered")
        self.assertEqual((self.count("visitor_exchanges"), len(self.model_calls())), (5, 5))
        self.assertEqual(self.query("select attempts, count(*) from channel_deliveries group by attempts order by attempts"), [(1, 1), (2, 4)])

    def test_a_reply_cut_off_by_a_crash_is_failed_on_restart_and_never_sent_again(self):
        from multiprocessing import get_context

        delivery_id = self.receive()
        begun = get_context("spawn").Event()
        first = self.start(self.config, self.provider_url, begun, hold=True)
        self.publish(self.org_id, delivery_id)
        self.assertTrue(begun.wait(30), "the reply began")
        self.assertEqual(self.delivery(delivery_id)[0], "sending")
        first.kill()
        first.join(10)
        queued = self.receive(inbound("E2", thread="T2"))
        unused = get_context("spawn").Event()  # Kept alive until the new worker has started.
        self.start(self.config, self.provider_url, unused)
        self.wait_for(lambda: self.delivery(delivery_id)[0] == "failed", "the interrupted reply was not failed")
        self.assertEqual(self.delivery(delivery_id)[1], UNKNOWN_OUTCOME)
        self.wait_for(lambda: self.delivery(queued)[0] == "sent", "a queued row was not redispatched on restart")
        self.assertEqual(len(self.attempts()), 2, "one attempt each: the crashed reply was not repeated")
        self.assertEqual(self.count("visitor_exchanges"), 2)
