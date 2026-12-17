from collections import Counter
from contextlib import nullcontext
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import UUID

import httpx
from sqlalchemy import select

from app.core.providers import PROVIDERS
from app.models.usage import UsageAttempt
from app.schemas.usage import Charge, Quantities
from app.services.tool_service import SCRAPERS
from app.services.usage_pricing import PriceBook, Rate
from support import AppTestCase, call, chat_frames, chat_result, final
from test_evaluations import EvaluationHarness
from usage_fixture import generation_workload, structured_reply


class UsageRuntimeTests(AppTestCase):
    def attempts(self, org=None):
        with self.services.usage.repository.read() as db:
            return list(db.scalars(select(UsageAttempt).where(
                UsageAttempt.org_id == (org or self.org_id)).order_by(UsageAttempt.started_at)))

    def test_ingestion_and_retrieval_match_actual_model_requests(self):
        other = self.create_org("Separate")
        job = self.upload().json()["job_id"]
        chat_result(self.client.post(self.base + "/chat", json={"question": "How long?"}))
        rows = self.attempts()
        assert [r.operation for r in rows] == [
            "extract", "embed_document", "vector_write", "answer", "embed_query", "vector_search", "answer"]
        assert {str(r.job_id) for r in rows[:3]} == {job}
        assert {r.channel for r in rows[:3]} == {"ingestion"}
        assert {r.channel for r in rows[3:]} == {"draft"}
        assert len({r.parent_id for r in rows}) == 2
        assert len(self.provider.requests) == len([r for r in rows if r.provider == "openrouter"]) == 4
        assert rows[4].quantities["texts"] == 1 and rows[4].quantities["input_tokens"] == 10
        assert rows[-1].quantities["output_tokens"] == 10
        assert all(r.status == "completed" and r.basis == "unpriced" for r in rows)
        assert self.attempts(other) == []

    def test_sdk_retry_has_a_new_identity_and_separate_usage(self):
        from openai import OpenAI
        from app.services.model_usage import ModelCall, ModelClient
        from app.services.usage_service import current_scope

        self.provider.throttle_once = True
        self.addCleanup(delattr, self.provider, "throttle_once")
        with self.services.usage.scope(self.org_id, "generation"):
            call = ModelCall(current_scope(self.org_id), "openrouter", "embed_generation", self.settings.embedding_model)
            with OpenAI(http_client=ModelClient(call), max_retries=1, api_key="test-only",
                        base_url=PROVIDERS["openrouter"].url) as client:
                client.embeddings.create(model=self.settings.embedding_model, input=["Example"], encoding_format="float")
        rows = self.attempts()
        assert len(self.provider.requests) == len({r.id for r in rows}) == 2
        assert [r.status for r in rows] == ["rejected", "completed"]
        assert rows[0].amount is None and rows[1].quantities["input_tokens"] == 10

    def test_failed_output_and_provider_rejection_still_count(self):
        self.provider.scripts["Broken"] = [{"role": "assistant", "content": "broken"}]
        for question in ("Broken", "Reject this request"):
            frames = chat_frames(self.client.post(self.base + "/chat", json={"question": question}))
            assert frames[-1]["type"] == "run.failed"
        rows = self.attempts()
        assert Counter(r.status for r in rows) == {"completed": 1, "rejected": 1}
        assert len(self.provider.requests) == 2
        assert rows[0].quantities["input_tokens"] == 50
        assert rows[1].amount is None

    def test_mixed_parallel_turn_and_late_charge(self):

        self.upload()
        self.provider.requests.clear()
        path = self.base + "/settings/integrations/contextdev"
        with patch.object(SCRAPERS["contextdev"], "scrape"):
            assert self.client.post(path, json={"api_key": "test-only"}).status_code == 204
            assert self.client.post(path + "/test", json={"url": "https://example.org/"}).status_code == 204
        assert self.client.patch(self.base + "/tools", json={"search_web": "contextdev"}).status_code == 204
        batch = call("retrieve_knowledge", query="policy")
        batch["tool_calls"].extend(call("search_web", "other", query="AI news")["tool_calls"])
        question = "Compare AI news with policy"
        self.provider.scripts[question] = [batch, None, final("Evidence [1] [2]", [1, 2])]
        web = httpx.Response(200, request=httpx.Request("POST", "https://example.org"), json={
            "results": [{"url": "https://example.org/", "title": "News", "description": "AI news"}],
            "creditsUsed": 3,
        })
        common = dict(currency="USD", start=datetime(2020, 1, 1, tzinfo=timezone.utc))
        recorder = self.services.usage
        recorder.prices = PriceBook(rates=[
            Rate(**common, provider="openrouter", model=PROVIDERS["openrouter"].default_model,
                 operation="answer", unit="million_tokens", price="2", cached="0.5", output="4"),
            Rate(**common, provider="openrouter", model=self.settings.embedding_model,
                 operation="embed_query", unit="request", price="0.01"),
            Rate(**common, provider="contextdev", operation="search_web", unit="credits", price="0.02"),
        ])
        self.provider.chat_usage = {"prompt_tokens": 1000, "completion_tokens": 300, "total_tokens": 1300,
                                    "prompt_tokens_details": {"cached_tokens": 200}}
        self.addCleanup(delattr, self.provider, "chat_usage")
        with patch("app.tools.scrapers.httpx.stream", return_value=nullcontext(web)) as send:
            chat_result(self.client.post(self.base + "/chat", json={"question": question}))
        rows = [r for r in self.attempts() if r.channel == "draft" and r.provider != "qdrant"]
        assert len({r.id for r in rows}) == len(self.provider.requests) + send.call_count == 4
        assert {r.basis for r in rows} == {"estimated"}
        assert {r.operation: r.amount for r in rows} == {
            "answer": Decimal("0.0029"), "embed_query": Decimal("0.01"), "search_web": Decimal("0.06")}
        receipt = Charge(basis="reported", amount=Decimal("0.0030"), currency="USD", source="provider", revision="v1")
        other = self.create_org("B")
        assert not recorder.finish(other, rows[0].id, "completed", Quantities(), receipt)
        for expected in (True, False):
            assert recorder.finish(self.org_id, rows[0].id, "completed", Quantities(), receipt) is expected
        assert recorder.repository.get(self.org_id, rows[0].id).amount == Decimal("0.0030")
        chat_result(self.client.post(self.base + "/chat", json={"question": "Hi"}))
        assert len([r for r in self.attempts() if r.channel == "draft" and r.provider != "qdrant"]) == 5
        assert len(self.provider.requests) == 4 and send.call_count == 1

    def test_generation_review_embeddings_and_judgement(self):
        self.provider.structured = structured_reply
        self.addCleanup(delattr, self.provider, "structured")
        adapter = self.services.evaluations.adapter
        config = self.client.get(self.base + "/evaluations/settings").json()
        config.update(**self.services.evaluations.releases.settings.draft_pipeline(self.org_id).embedding_settings(),
                      metrics=["context_precision"], retries=0)
        passage = {"text": "Returns are accepted within 30 days.", "chunk": 1, "page": None}
        usage = {}
        with patch("app.services.ragas_service.question_generator", generation_workload):
            cases = adapter.generate(self.org_id, [passage], config, usage)
        assert usage["responses"] == 2
        execution = {"answer": "30 days.", "retrieved_contexts": [passage], "kind": "answer"}
        scores = adapter.score(self.org_id, cases[0], execution, config)
        assert scores["context_precision"]["status"] == "scored"
        rows = self.attempts()
        assert len(rows) == len(self.provider.requests) == 5
        assert [r.operation for r in rows] == ["embed_generation", "embed_generation", "generate", "review", "judge"]
        assert [r.quantities["texts"] for r in rows[:2]] == [1, 2]
        assert [r.channel for r in rows] == ["generation"] * 4 + ["evaluation"]


class UsageJobTests(EvaluationHarness):
    def test_generation_and_evaluation_have_independent_attempts(self):
        self.provider.structured = structured_reply
        self.addCleanup(delattr, self.provider, "structured")
        self.provider.requests.clear()
        base = self.base + "/evaluations"
        settings = self.client.get(base + "/settings").json()
        settings.update(metrics=["context_precision"], retries=0)
        assert self.client.patch(base + "/settings", json=settings).status_code == 200
        dataset = self.client.post(base + "/datasets", json={"document_id": self.doc["id"]}).json()
        with patch("app.services.ragas_service.question_generator", generation_workload):
            self.service.execute(self.org_id, dataset["job_id"])
        self.approve(dataset["dataset_id"])
        run = self.run_dataset(dataset["dataset_id"])
        for _ in range(2):
            self.service.execute(self.org_id, run["job_id"])
        with self.services.usage.repository.read() as db:
            rows = list(db.scalars(select(UsageAttempt).where(
                UsageAttempt.org_id == self.org_id, UsageAttempt.channel.in_(("generation", "evaluation")),
                UsageAttempt.provider == "openrouter").order_by(UsageAttempt.started_at)))
        assert len(rows) == len(self.provider.requests) == 8
        assert [r.operation for r in rows] == [
            "embed_generation", "embed_generation", "generate", "review", "answer", "embed_query", "answer", "judge"]
        assert {r.job_id for r in rows[:4]} == {UUID(dataset["job_id"])}
        assert {r.job_id for r in rows[4:]} == {UUID(run["job_id"])}
        assert {r.run_id for r in rows[4:]} == {UUID(run["run_id"])}
