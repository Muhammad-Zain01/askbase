from unittest.mock import patch
from types import SimpleNamespace

import pytest

from app.core.errors import ServiceError

from sqlalchemy import select

from app.models.usage import UsageAttempt
from app.core.target import Target
from test_evaluations import EvaluationHarness
from support import AppTestCase, chat_result
from tests.usage_fixture import generation_workload, structured_reply
from tests.version_names import named


class RoleRoutingTests(AppTestCase):
    def save(self, **values):
        return self.client.patch(self.base + "/settings", json=values)

    def test_split_rotation_version_and_unrelated_outage(self):
        response = self.save(embedding_slot="embedding", embedding_api_key="separate")
        assert response.status_code == 200 and "separate" not in response.text
        assert self.upload().status_code == 202
        assert self.provider.credentials == ["Bearer separate"]
        assert self.client.post(self.base + "/versions", json=named()).status_code == 201
        self.publish_ingestion.reset_mock()
        assert self.save(provider="openai", chat_model="openai/answer", api_key="answer").status_code == 200
        self.publish_ingestion.assert_not_called()
        self.provider.credentials.clear()
        for target in ("draft", "v1"):
            chat_result(self.client.post(self.base + "/chat", json={"question": "How long?", "target": target}))
        assert self.provider.credentials == ["Bearer answer", "Bearer separate", "Bearer answer",
                                             "Bearer test-only", "Bearer separate", "Bearer test-only"]
        assert self.save(embedding_api_key="rotated").status_code == 200
        self.publish_ingestion.assert_not_called()
        with self.database() as db:
            db.execute("UPDATE provider_credentials SET encrypted_key='' WHERE org_id=%s AND provider='openai'",
                       (self.org_id,))
        assert self.upload("next.txt").status_code == 202
        assert self.provider.credentials[-1] == "Bearer rotated"
        assert self.save(api_key=None).status_code == 422
        assert self.save(embedding_slot="primary", embedding_api_key="invalid").status_code == 422

    def test_generation_uses_independent_embedding_and_judge(self):
        self.provider.structured = structured_reply
        self.addCleanup(delattr, self.provider, "structured")
        path = self.base + "/evaluations/settings"
        original = self.client.get(path).json()
        assert self.save(provider="openai", chat_model="openai/chat", api_key="direct").status_code == 200
        assert self.client.get(path).json() == original
        assert self.save(embedding_slot="embedding", embedding_api_key="vectors").status_code == 200
        config = dict(original, judge_provider="openai", judge_model="openai/judge",
                      metrics=["context_precision"], retries=0)
        assert self.client.patch(path, json=config).status_code == 200
        service = self.services.evaluations
        pipeline = service.versions.pipeline(self.org_id, Target.draft())
        config.update(pipeline.embedding_settings())
        passage = {"text": "Returns are accepted within 30 days.", "chunk": 1, "page": None}
        with patch("app.services.ragas_service.question_generator", generation_workload):
            cases = service.adapter.generate(self.org_id, [passage], config, {})
        service.adapter.score(self.org_id, cases[0], {"answer": "30 days.", "retrieved_contexts": [passage], "kind": "answer"}, config)
        with service.repository.read() as db:
            rows = db.execute(select(UsageAttempt.operation, UsageAttempt.provider).where(
                UsageAttempt.org_id == self.org_id).order_by(UsageAttempt.started_at)).all()
        assert len(rows) == len(self.provider.credentials) == 5
        for (operation, provider), credential in zip(rows, self.provider.credentials, strict=True):
            if operation == "judge":
                assert provider == "openai" and credential == "Bearer direct"
            else:
                assert provider == "openrouter"
                assert credential == ("Bearer vectors" if operation == "embed_generation" else "Bearer test-only")

    def test_version_refuses_equal_dimension_profile_changes_before_any_send(self):
        self.upload()
        assert self.client.post(self.base + "/versions", json=named()).status_code == 201
        retrieval = self.services.evaluations.agent.retrieval
        target = Target.of_version(1)
        original = retrieval.versions.pipeline(self.org_id, target)
        self.provider.requests.clear()
        for changes in ({"revision": "other"}, {"provider": "openai"}, {"dimensions": 3072},
                        {"normalization": "l2"}, {"document_mode": "different"}):
            profile = original.embedding_profile.model_copy(update=changes)
            pipeline = original.model_copy(update={"embedding_profile": profile})
            turn = SimpleNamespace(org_id=self.org_id, target=target, pipeline=pipeline, version=1)
            with pytest.raises(ServiceError, match="embedding profile"):
                retrieval.search(turn, "How long?")
        assert self.provider.requests == []


class FrozenRoleTests(EvaluationHarness):
    def test_old_version_after_draft_change_and_deletion_uses_current_judge(self):
        self.provider.structured = structured_reply
        self.addCleanup(delattr, self.provider, "structured")
        dataset = self.generate()["dataset_id"]
        self.approve(dataset)
        assert self.client.post(self.base + "/versions", json=named()).status_code == 201
        changed = self.client.patch(self.base + "/settings", json={
            "provider": "openai", "api_key": "direct", "chat_model": "openai/new",
            "embedding_provider": "openai", "embedding_slot": "primary"})
        assert changed.status_code == 200
        jobs = self.services.ingestion_jobs
        rebuild, = jobs.repository.queued_ids(self.org_id)
        jobs.execute(self.org_id, rebuild)
        assert self.client.post(self.base + "/versions", json=named()).status_code == 201
        path = self.base + "/evaluations/settings"
        config = dict(self.client.get(path).json(), judge_provider="openai", judge_model="openai/judge",
                      metrics=["context_precision"], retries=0)
        assert self.client.patch(path, json=config).status_code == 200
        assert self.client.delete(self.base + "/documents/" + self.doc["id"]).status_code == 204
        url = self.base + "/evaluations/runs"
        run = self.client.post(url, json={"dataset_id": dataset, "target": "v1"}).json()
        self.provider.credentials.clear()
        self.service.process(self.claim())
        report = self.client.get(url + "/" + run["run_id"]).json()
        assert report["status"] == "completed"
        assert report["config"]["judge_provider"] == "openai"
        assert report["config"]["rag"]["embedding_profile"]["provider"] == "openrouter"
        assert self.provider.credentials == ["Bearer test-only"] * 3 + ["Bearer direct"]
        with self.repo.read() as db:
            assert db.execute(select(UsageAttempt.operation, UsageAttempt.provider).where(
                UsageAttempt.org_id == self.org_id, UsageAttempt.channel == "evaluation",
                UsageAttempt.provider.in_(["openrouter", "openai"])).order_by(UsageAttempt.started_at)).all() == [
                    ("answer", "openrouter"), ("embed_query", "openrouter"),
                    ("answer", "openrouter"), ("judge", "openai")]
        assert self.client.put(self.channel_url("web") + "/version", json={"version": 1}).status_code == 200
        assert self.service.versions.channels.resolve_version(self.org_id, self.channel_id("web")) == 1


class RebuildTests(AppTestCase):
    def test_recovery_discards_late_completion_and_retains_last_good_settings(self):
        self.upload()
        self.upload("more.txt")
        assert self.client.post(self.base + "/versions", json=named()).status_code == 201
        changes = dict(chunk_size=500, chunk_overlap=40, embedding_provider="openai",
                       embedding_slot="embedding", embedding_api_key="vector")
        jobs = self.services.ingestion_jobs
        repo = jobs.repository
        self.publish_ingestion.reset_mock()
        self.provider.credentials.clear()
        path = self.base + "/settings"
        assert self.client.patch(path, json=changes).status_code == 200
        self.publish_ingestion.assert_called_once()
        job, = repo.queued_ids(self.org_id)
        first = repo.claim(self.org_id, job)
        assert repo.claim(self.org_id, job) is None
        assert self.client.patch(path, json={"chunk_size": 600}).status_code == 200
        assert self.client.post(self.base + "/versions", json=named()).status_code == 409
        repo.recover(self.org_id)
        current = repo.claim(self.org_id, job)
        assert current["attempts"] > first["attempts"]
        assert not repo.finish(self.org_id, job, attempt=first["attempts"])
        assert repo.get(self.org_id, job)["status"] == "running"
        assert self.client.post(self.base + "/versions", json=named()).status_code == 409
        completed = []
        original = jobs.reindex_document

        def interrupt(org, document, pipeline):
            if completed:
                raise ServiceError(502, "Fixture interrupted.")
            original(org, document, pipeline)
            completed.append(document["id"])

        with patch.object(jobs, "reindex_document", side_effect=interrupt):
            jobs.process(current)
        assert len(completed) == 1 and self.provider.credentials == ["Bearer vector"]
        assert repo.get(self.org_id, job)["status"] == "failed"
        recovery = self.client.get(path).json()["previous_index"]
        assert (recovery["chunk_size"], recovery["embedding_provider"]) == (1000, "openrouter")
        assert self.client.post(self.base + "/versions", json=named()).status_code == 409
        chat_result(self.client.post(self.base + "/chat", json={"question": "How long?", "target": "latest"}))
        assert self.provider.credentials[-3:] == ["Bearer test-only"] * 3
        jobs.retry(self.org_id, job)
        jobs.execute(self.org_id, job)
        assert self.provider.credentials[-2:] == ["Bearer vector"] * 2
        assert not repo.draft_stale(self.org_id)
        assert self.client.get(path).json()["previous_index"] is None
        assert self.client.post(self.base + "/versions", json=named()).json()["point_count"] == 2
        assert {p["chunk_size"] for p in self.services.vectors.passages(self.org_id, "draft")} == {600}

    def test_unreadable_embedding_key_does_not_erase_draft(self):
        self.upload()
        settings = self.base + "/settings"
        assert self.client.patch(settings, json={"chunk_size": 500}).status_code == 200
        jobs = self.services.ingestion_jobs
        job, = jobs.repository.queued_ids(self.org_id)
        with self.database() as db:
            db.execute("UPDATE provider_credentials SET encrypted_key='' WHERE org_id=%s", (self.org_id,))
        jobs.execute(self.org_id, job)
        assert jobs.repository.get(self.org_id, job)["status"] == "failed"
        assert len(self.services.vectors.passages(self.org_id, "draft")) == 1


class RoleSettingsTests(AppTestCase):
    def test_setup_and_validation_are_scoped_and_write_nothing_on_failure(self):
        from support import org_setup
        path = self.base + "/settings"
        original = self.client.get(path).json()
        for invalid in [{"api_key": "rejected"}, {"embedding_slot": "embedding", "embedding_api_key": "rejected"},
                        {"embedding_slot": "embedding"}, {"embedding_api_key": None},
                        {"embedding_provider": "openai", "embedding_slot": "primary"}]:
            response = self.client.patch(path, json=invalid)
            assert response.status_code == 422 and "rejected" not in response.text
            assert self.client.get(path).json() == original
        for role in ("chat", "embedding"):
            body = {"role": role, "provider": "openrouter", "slot": "primary"}
            assert self.client.post(path + "/test", json=body).status_code == 204
            assert self.client.post(path + "/test", json={**body, "api_key": "rejected"}).status_code == 422
        other = self.create_org("Separate", embedding_provider="openai", embedding_slot="embedding",
                                embedding_api_key="vector-only")
        saved = self.client.get(self.base_of(other) + "/settings")
        assert [item["provider"] for item in saved.json()["credentials"] if item["slot"] == "embedding"] == ["openai"]
        assert "vector-only" not in saved.text
        assert self.client.get(path).json() == original
        body = org_setup("Rejected", embedding_provider="openai", embedding_slot="primary")
        assert self.client.post("/api/v1/orgs", json=body).status_code == 422
        self.publish_ingestion.assert_not_called()
        assert not self.provider.requests

    def test_racing_settings_writes_and_unavailable_encryption_key(self):
        from test_migrations import race
        path = self.base + "/settings"
        stamp = self.client.get(path).json()["updated_at"]
        assert sorted(race(lambda i: self.client.patch(path, json={
            "chunk_size": 400 + i, "expected_updated_at": stamp}).status_code)) == [200, 409]
        self.publish_ingestion.assert_called_once()
        key = self.settings.data_dir / "provider-encryption.key"
        key.rename(key.with_suffix(".missing"))
        assert self.client.patch(path, json={"api_key": "forbidden"}).status_code == 503
        from fastapi.testclient import TestClient
        from app.application import create_app

        with TestClient(create_app(self.settings)) as restarted:
            self.sign_in(restarted)
            assert restarted.get(path).status_code == 200
            assert restarted.post(path + "/test", json={
                "provider": "openrouter", "role": "chat", "slot": "primary"}).status_code == 503
        assert not key.exists()

    def test_reject_offline_before_rotation_and_preserve_assistant_override(self):
        import httpx
        path = self.base + "/settings"
        assert self.client.patch(self.base + "/assistant", json={"chat_model": "other/answer"}).status_code == 200
        original = self.client.get(path).json()
        with patch("httpx.Client.stream", side_effect=httpx.ConnectError("private-sentinel")):
            response = self.client.patch(path, json={"api_key": "candidate"})
            assert response.status_code == 503 and "private-sentinel" not in response.text
        blocked = self.client.patch(path, json={"provider": "openai", "api_key": "direct"})
        assert blocked.status_code == 422 and "Answer settings" in blocked.json()["detail"]
        assert self.client.get(path).json() == original

    def test_closed_setup_cannot_probe_an_arbitrary_provider_key(self):
        from support import org_setup, PASSWORD
        with patch("app.services.settings_service.SettingsService.check_key") as probe:
            response = self.client.post("/api/v1/auth/register", json={
                "email": "second@example.org", "name": "Second", "password": PASSWORD,
                "organization": org_setup("Closed")})
            assert response.status_code == 403
            probe.assert_not_called()

    def test_member_cannot_use_stored_key_test_or_rotate_either_key(self):
        from support import PASSWORD
        member = {"email": "member@example.org", "password": PASSWORD}
        assert self.client.post(self.base + "/members", json=member).status_code == 201
        assert self.client.post("/api/v1/auth/login", json=member).status_code == 200
        path = self.base + "/settings"
        original = self.client.get(path).json()
        with patch("app.services.settings_service.SettingsService.check_key") as probe:
            for role in ("chat", "embedding"):
                body = {"role": role, "provider": "openrouter", "slot": "primary"}
                assert self.client.post(path + "/test", json=body).status_code == 403
            for field in ("api_key", "embedding_api_key"):
                assert self.client.patch(path, json={field: "other"}).status_code == 403
            probe.assert_not_called()
        assert self.client.get(path).json() == original
