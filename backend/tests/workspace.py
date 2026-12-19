"""Explicit browser suite. Run from backend with PYTHONPATH=. and disposable services."""
import argparse
import base64
import os
import socket
import subprocess
from collections import Counter
from contextlib import ExitStack, closing, contextmanager
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from multiprocessing import get_context
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep
from unittest.mock import patch
from urllib.parse import urlsplit

import uvicorn
from celery.signals import before_task_publish, worker_ready
from httpx import Client
from qdrant_client import QdrantClient
from redis import Redis
from sqlalchemy import Engine, event, text

from app.agent_events.wire import frame
from app.application import create_app
from app.core.config import Settings
from app.core.providers import PROVIDERS
from app.repositories.vector_repository import VectorRepository
from app.workers.worker import run_worker
from assistant_fixture import check_assistant, simulated_tools
from chat_fixture import check_activity, check_chat, simulated_judge
from dashboard_fixture import check_dashboard, dashboard_fixture
from dispatch_fixture import (
    ControlledProvider, PausedAnswer, check_offers, observe_cancellation, observe_dispatch, race_scripts,
)
from knowledge_fixture import check_knowledge, website
from gmail_fixture import check_gmail, simulated_gmail, worker_adapters
from slack_fixture import check_slack, simulated_slack
from push_fixture import check_push, push_servers, push_worker
from support import ProviderHandler, call, final
from tests.postgres import test_schema
from tool_adapters import day_tool
from usage_fixture import WebsiteConnection, check_usage, generation_workload, seed_usage, structured_reply
from word_fixture import paragraph, word


@dataclass(frozen=True, kw_only=True)
class Expected:
    """External HTTP attempts include rejected requests. Dispatches count submissions, not worker retries."""

    embeddings: int = 0
    chat: int = 0
    streams: int = 0
    failed: int = 0
    ingestion: int = 0
    evaluation: int = 0
    deliveries: int = 0


CASES = {
    "SBR": Expected(embeddings=1, ingestion=1, chat=12, streams=9),
    "SB": Expected(embeddings=1, ingestion=1, chat=3, streams=3),
    "E7-setup": Expected(),
    "E6-B": Expected(),
    "E5-D": Expected(),
    "E5-E": Expected(),
    "E5-B": Expected(embeddings=11, chat=13, streams=3, ingestion=3, evaluation=2),
    "E0-A": Expected(embeddings=3, chat=5, streams=2, ingestion=1, evaluation=1),
    "E0-B": Expected(embeddings=2, chat=3, streams=2, failed=1, ingestion=1),
    "E0-C": Expected(embeddings=3, chat=7, streams=4, failed=2, ingestion=1),
    "E0-D": Expected(embeddings=2, ingestion=2),
    "E1-A": Expected(),
    "E1-B": Expected(embeddings=1, ingestion=1),
    "E1-C": Expected(),
    "E1-D": Expected(),
    "E2-A": Expected(embeddings=5, ingestion=4),
    "E2-B": Expected(embeddings=3, ingestion=2),
    "E2-C": Expected(embeddings=5, ingestion=5),
    "E2-D": Expected(embeddings=3, ingestion=2),
    "E4-C": Expected(embeddings=5, chat=9, streams=5, ingestion=1),
    "E4-D": Expected(embeddings=13, chat=24, streams=8, ingestion=2, evaluation=2),
    "E4-B": Expected(embeddings=5, chat=14, streams=7, ingestion=1),
    "E4-A": Expected(chat=4, streams=3),
    "E3-A": Expected(embeddings=2, chat=2, streams=1, ingestion=1),
    "E3-B": Expected(chat=4, streams=3, failed=2),
    "E3-C": Expected(),
    "E3-D": Expected(embeddings=7, chat=13, streams=5, ingestion=1, evaluation=1),
    "E3-E": Expected(embeddings=1, ingestion=1),
    "E3-F": Expected(embeddings=1, ingestion=1),
    "E3-G": Expected(embeddings=1, ingestion=1, chat=2),
    "E3-H": Expected(embeddings=3, ingestion=1, chat=4, deliveries=1),
}
FRONTEND = Path(__file__).resolve().parents[2] / "frontend"


def service(name: str) -> str:
    url = os.environ[name]
    parsed = urlsplit(url)
    if parsed.hostname != "127.0.0.1" or not parsed.port or parsed.port in (5432, 5433, 6333, 6379, 6380):
        raise ValueError(f"{name} must point to an isolated loopback port")
    return url


def configure_provider(url: str) -> None:
    for name, provider in PROVIDERS.items():
        PROVIDERS[name] = replace(provider, url=url)


def worker(config: Settings, provider_url: str, ready, case: str) -> None:
    configure_provider(provider_url)

    @worker_ready.connect(weak=False)
    def mark_ready(**kwargs):
        ready.set()

    with (ExitStack() as stack,
          observe_dispatch(case, worker=True),
          simulated_judge(case)):
        stack.enter_context(day_tool())
        if case == "E5-B":
            stack.enter_context(patch("app.services.ragas_service.question_generator", generation_workload))
            stack.enter_context(patch("app.services.website_crawler.public_addresses", return_value=["192.0.2.1"]))
            stack.enter_context(patch("app.services.website_crawler.http.client.HTTPSConnection", WebsiteConnection))
        else:
            stack.enter_context(patch("app.services.website_crawler.fetch", website(case)))
        if case == "E3-H":
            stack.enter_context(push_worker())
        elif adapters := worker_adapters():  # The worker checks mailboxes, so it must reach the local mail servers.
            stack.enter_context(patch("app.composition.channel_adapters", adapters))
        run_worker(config)
        if case == "E5-B":
            assert WebsiteConnection.requests == ["/robots.txt", "/"]


@contextmanager
def running_worker(config: Settings, provider_url: str, case: str):
    context = get_context("spawn")
    ready = context.Event()
    child = context.Process(target=worker, args=(config, provider_url, ready, case))
    child.start()
    try:
        if not ready.wait(30):
            raise RuntimeError("Worker did not become ready")
        yield
    finally:
        child.terminate()
        child.join(20)
        if child.is_alive():
            child.kill()
            child.join()
        if child.exitcode != 0:
            raise RuntimeError(f"Worker exit status {child.exitcode}")


@contextmanager
def serving(config: Settings):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(create_app(config), access_log=False, log_level="warning"))
        thread = Thread(target=server.run, kwargs={"sockets": [listener]})
        thread.start()
        try:
            deadline = monotonic() + 15
            while not server.started:
                if not thread.is_alive() or monotonic() > deadline:
                    raise RuntimeError("API did not become ready")
                sleep(0.05)
            yield f"http://127.0.0.1:{listener.getsockname()[1]}"
        finally:
            server.should_exit = True
            thread.join(15)
            if thread.is_alive():
                raise RuntimeError("API did not drain")


@contextmanager
def model(case: str):
    handler = ControlledProvider if case in ("E3-B", "E4-C") else ProviderHandler
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as provider:
        provider.requests = []
        provider.credentials = []
        provider.scripts = race_scripts() if case == "E3-B" else {}
        if case == "E4-C":
            provider.chat_usage = {"prompt_tokens": 50, "completion_tokens": 10, "total_tokens": 60, "cost": 0.003}
            provider.scripts = {"stop": PausedAnswer(), "disconnect": PausedAnswer()}
        if case in ("SB", "SBR"):
            def submit(body):
                tools = [t["function"] for t in body["tools"] if t["function"]["name"].startswith("supabase_")]
                if case == "SBR":
                    import re

                    question = next(m["content"] for m in reversed(body["messages"]) if m["role"] == "user")
                    if question == "Submit open":
                        provider.exposures = [*getattr(provider, "exposures", []), len(tools)]
                    if body["messages"][-1]["role"] == "tool":
                        if question == "Count open":
                            assert "count" in body["messages"][-1]["content"]
                            return final("Count checked. [1]", [1])
                        assert "slot" in body["messages"][-1]["content"]
                        return final("Slot available. [1]", [1])
                    if question == "Count open":
                        tool, = [t for t in tools if not t["parameters"]["properties"]]
                        return call(tool["name"])
                    if question.startswith("Close "):
                        tool, = [t for t in tools if "reference" in t["parameters"]["properties"]]
                        return call(tool["name"], reference=question.split()[1])
                    match = re.search(r"(Check|Book) (slot[a-f0-9]+)", question)
                    if match:
                        assert len(tools) == 3
                        if match[1] == "Check":
                            tool, = [t for t in tools if "code" in t["parameters"]["properties"]]
                            return call(tool["name"], code=match[2])
                        tool, = [t for t in tools if "slot_code" in t["parameters"]["properties"]]
                        return call(tool["name"], slot_code=match[2], email="test@example.invalid")
                tool, = [t for t in tools if "description" in t["parameters"]["properties"]]
                return call(tool["name"], description="open")
            provider.structured = submit
        if case == "E3-G":
            def write_note(body):
                if body["messages"][-1]["role"] == "tool":
                    return final("Added. [1]", [1])
                tool, = body["tools"]
                assert tool["function"]["name"].startswith("api_Notes_request_")
                return call(tool["function"]["name"], title="Delivery")

            provider.structured = write_note
        if case == "E5-B":
            provider.structured = structured_reply
            provider.chat_usage = {"prompt_tokens": 50, "completion_tokens": 10, "total_tokens": 60, "cost": 0.003}
        provider.fail_embedding = case == "E0-D"
        thread = Thread(target=provider.serve_forever)
        thread.start()
        try:
            yield provider
        finally:
            provider.shutdown()
            thread.join()


def verify(engine: Engine, vectors: VectorRepository, case: str) -> None:
    with engine.begin() as db:
        org = db.execute(text("select id from organizations where name = 'Workspace A'")).scalar_one()

        def rows(sql: str):
            return db.execute(text(sql + " where org_id = :org"), {"org": org}).all()

        assert rows("select status, attempts from ingestion_jobs") == [("completed", 2 if case == "E0-D" else 1)]
        assert rows("select status, chunk_count from documents") == [("ready", 1)]
        if case in ("E0-B", "E0-C"):
            assert sorted(rows("select role from messages")) == [("assistant",), ("user",)]
            assert rows("select status from visitor_exchanges") == ([("answered",)] if case == "E0-C" else [])
        if case == "E0-A":
            assert rows("select status from evaluation_runs") == [("completed",)]
            result, = rows("select status, data from evaluation_results")
            assert result.status == "completed" and result.data["metrics"]["expected_behavior"]["value"] == 1
            assert sorted(rows("select number, point_count from versions")) == [(1, 1), (2, 1)]
            assert rows("select version, feedback from visitor_exchanges") == [(2, "up")]
            # Keep the rated exchange inside retention but outside a seven-day window.
            aged = (datetime.now(timezone.utc) - timedelta(days=10)).isoformat()
            db.execute(text("update visitor_exchanges set created_at = :at where org_id = :org"),
                       {"org": org, "at": aged})
            assert rows("select created_at, feedback from visitor_exchanges") == [(aged, "up")]
            messages = rows("select role, citations from messages")
            assert sorted(row.role for row in messages) == ["assistant", "user"]
            citation, = next(row.citations for row in messages if row.role == "assistant")
            assert citation["filename"] == "policy.md"
            assert citation["text"] == "Returns are accepted within 30 days."
            assert sorted(rows("select review_status from evaluation_cases")) == [("approved",), ("pending",)]
            assert rows("select status from evaluation_jobs") == [("completed",)]
        else:
            assert not rows("select id from evaluation_jobs")
    passage, = vectors.passages(org, "draft")
    assert passage["text"] == "Returns are accepted within 30 days."


def cleanup(engine: Engine, vectors: VectorRepository) -> None:
    with engine.connect() as db:
        orgs = db.execute(text("select id from organizations")).scalars().all()
    for org in orgs:
        for number in (1, 2):
            if vectors.snapshot_exists(org, number):
                vectors.delete_snapshot(org, number)
        vectors.reset_draft(org)


@contextmanager
def metrics(qdrant_url: str):
    """Measure actual API-side statements and outgoing vector requests during the journey."""
    counts = Counter()
    send = Client.send

    def count_statement(*args):
        counts["sql"] += 1

    def count_request(client, request, **kwargs):
        if str(request.url).startswith(qdrant_url + "/"):
            counts["qdrant " + request.method] += 1
        return send(client, request, **kwargs)

    event.listen(Engine, "before_cursor_execute", count_statement)
    try:
        with patch.object(Client, "send", count_request):
            yield
    finally:
        event.remove(Engine, "before_cursor_execute", count_statement)
        print("API", dict(counts))


def run(case: str, width: int) -> None:
    service("TEST_DATABASE_URL")
    broker = service("TEST_WORKER_REDIS_URL")
    if broker == service("TEST_REDIS_URL"):
        raise ValueError("Use a separate test broker")
    url = service("TEST_QDRANT_URL")
    with ExitStack() as resources:
        redis = resources.enter_context(closing(Redis.from_url(broker)))
        if redis.dbsize():
            raise RuntimeError("Use an empty dedicated test broker")
        client = resources.enter_context(closing(QdrantClient(url=url, check_compatibility=False)))
        before = client.get_collections()
        if before.collections:
            raise RuntimeError("Use a dedicated empty Qdrant instance and run journeys serially")
        directory = Path(resources.enter_context(TemporaryDirectory()))
        if case == "E5-B":
            import json
            (directory / "usage-rates.json").write_text(json.dumps({"rates": [
                dict(provider="openrouter", model="openai/text-embedding-3-small", operation=operation,
                     unit="request", price="0.01", currency="USD", start="2020-01-01T00:00:00Z")
                for operation in ("embed_query", "embed_document", "embed_generation")
            ]}))
        engine = resources.enter_context(test_schema())
        config = Settings(database_url=engine.url.set(drivername="postgresql").render_as_string(hide_password=False),
                          data_dir=directory, redis_url=broker, qdrant_url=url)
        if os.getenv("ASKBASE_TEST_FRONTEND"):
            config = replace(config, frontend_dir=Path(os.environ["ASKBASE_TEST_FRONTEND"]))
        if case in ("SB", "SBR"):
            from supabase_fixture import browser_gateway
            gateway = browser_gateway(resources, booking=case == "SBR")

            config = replace(config, supabase_tools=True)
        vectors = VectorRepository(client, directory, config.max_chunks)
        resources.callback(cleanup, engine, vectors)
        provider = resources.enter_context(model(case))
        if case == "E4-C":
            terminal = resources.enter_context(observe_cancellation(provider))
        provider_url = f"http://127.0.0.1:{provider.server_port}/api/v1"
        configure_provider(provider_url)
        calls = Counter()

        def published(sender, **kwargs):
            calls[sender] += 1

        before_task_publish.connect(published)
        resources.callback(before_task_publish.disconnect, published)
        # Chromium can discard SSE response bodies once the client closes its reader.
        # Check the real serialized events at the server and visible outcomes in Chromium.
        frames = []
        def capture(event):
            encoded = frame(event)
            assert "private-provider-sentinel" not in encoded and "AuthenticationError" not in encoded
            if case == "E4-B":
                check_activity(event, frames)
            frames.append((event["runId"], event["type"]))
            return encoded

        resources.enter_context(patch("app.agent_events.stream.frame", capture))
        resources.enter_context(day_tool())
        slack = resources.enter_context(simulated_slack(case))
        gmail = resources.enter_context(simulated_gmail(case))
        if case == "E3-H":
            push = resources.enter_context(push_servers())
        with (running_worker(config, provider_url, case), serving(config) as origin,
              dashboard_fixture(origin, config.database_url, case), simulated_tools(case), metrics(url), observe_dispatch(case)):
            if case in ("E5-D", "E5-E"):
                seed_usage(origin, config.database_url, case)
            env = os.environ.copy()
            if case == "SBR":
                env["TEST_SLOTS"] = ",".join(gateway.slots)
            if case == "E2-A":
                env["TEST_DOCX"] = base64.b64encode(word(paragraph("Fixture beta"))).decode("ascii")
            subprocess.run(["node", str(FRONTEND / "e2e/workspace.cjs"), origin, case, str(width), provider_url],
                           check=True, timeout=120, env=env)
        starts = [run for run, kind in frames if kind == "run.started"]
        ends = [run for run, kind in frames if kind in ("run.failed", "run.completed", "run.cancelled")]
        expected = CASES[case]
        if case == "E4-C":
            assert [run for run, _ in terminal] == starts
            assert [kind for _, kind in terminal] == [
                "run.completed", "run.cancelled", "run.completed", "run.cancelled", "run.completed",
            ]
            assert len(set(ends)) == len(ends)
            assert [run for run, kind in terminal if kind == "run.completed"] == [
                run for run, kind in frames if kind == "run.completed"
            ]
        else:
            assert starts == ends
        assert len(set(starts)) == len(starts) == expected.streams
        assert sum(kind == "run.failed" for _, kind in frames) == expected.failed
        if case in ("SB", "SBR"):
            gateway.verify()
            if case == "SBR":
                assert provider.exposures == [5, 3, 3]
            assert len(gateway.receipts) == (5 if case == "SBR" else 2)
            # Builder checks a count and, in SQL mode, both empty and matching reads.
            assert sum(d["op"] == "execute" for d in gateway.calls) == (11 if case == "SBR" else 3)
            with engine.connect() as db:
                assert sorted(db.exec_driver_sql("select status from supabase_actions where encrypted is null").scalars()) == [
                    *(["completed"] * len(gateway.receipts)), "declined"]
        elif case == "E7-setup":
            with engine.connect() as db:
                assert db.exec_driver_sql("""
                    SELECT provider,embedding_provider,values->>'judge_provider' FROM organization_settings s
                    JOIN evaluation_settings e USING (org_id) ORDER BY provider
                """).all() == [("anthropic", "openai", "openai"), ("gemini", "openai", "openai"),
                               ("openrouter", "openrouter", "openrouter")]
        elif case == "E6-B":
            with engine.connect() as db:
                assert db.exec_driver_sql("""
                    SELECT name,provider,embedding_provider,embedding_slot FROM organizations o
                    JOIN organization_settings s ON o.id=s.org_id ORDER BY name
                """).all() == [("Workspace A", "openrouter", "openrouter", "primary"),
                               ("Workspace B", "openai", "openrouter", "embedding")]
                assert db.exec_driver_sql("SELECT count(*) FROM ingestion_jobs").scalar() == 0
                assert all("role-sentinel" not in key for key in db.exec_driver_sql(
                    "SELECT encrypted_key FROM provider_credentials").scalars())
        elif case.startswith("E5-"):
            check_usage(engine, case)
        elif case.startswith("E1-"):
            check_dashboard(engine, case)
        elif case.startswith("E2-"):
            check_knowledge(engine, vectors, case)
        elif case.startswith("E4-"):
            check_chat(engine, case, frames, provider.requests)
        elif case == "E3-H":
            check_push(engine, *push)
        elif case == "E3-E":
            check_slack(engine, slack)
        elif case == "E3-F":
            check_gmail(engine, gmail)
        elif case.startswith("E3-"):
            check_assistant(engine, case, provider.requests)
            check_offers(case, provider.requests)
        else:
            verify(engine, vectors, case)
        print(case, width, "dispatches", dict(calls), "model", dict(Counter(p for p, _ in provider.requests)))
        # Only API submissions are observed here. Mailbox polling submits from inside the worker.
        assert calls == Counter({"askbase.ingest": expected.ingestion, "askbase.evaluate": expected.evaluation,
                                 "askbase.deliver": expected.deliveries})
        assert Counter(path for path, _ in provider.requests) == Counter({
            "/api/v1/embeddings": expected.embeddings, "/api/v1/chat/completions": expected.chat,
        })
    with closing(QdrantClient(url=url, check_compatibility=False)) as check:
        assert check.get_collections() == before


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("case", choices=CASES)
    parser.add_argument("width", type=int, choices=[360, 767, 768, 1440])
    args = parser.parse_args()
    run(args.case, args.width)
