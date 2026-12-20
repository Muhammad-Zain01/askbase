"""Loopback contracts for model transports and their authorized roles."""
from types import SimpleNamespace

import pytest

from app.core.errors import ServiceError
from app.schemas.model_roles import EmbeddingProfile
from app.services.model_service import checked_embeddings
from native_fixture import NATIVE_MODELS
from support import chat_frames, chat_result
from test_assistant import AssistantCase
from tests.version_names import named


def test_embedding_batch_requires_one_finite_vector_for_each_input():
    profile = EmbeddingProfile.resolve("openai", "openai/text-embedding-3-small")

    def row(index, value=0.1):
        return SimpleNamespace(index=index, embedding=[value] * profile.dimensions)

    ordered = checked_embeddings([row(1, 0.2), row(0)], 2, profile)
    assert [item.embedding[0] for item in ordered] == [0.1, 0.2]
    for rows in ([row(0)], [row(1), row(1)], [row(-1), row(1)], [row(0), row(2)],
                 [row(0), row(1, float("nan"))], [row(0), row(1, float("inf"))],
                 [row(0), row(1, True)], [row(0), SimpleNamespace(index=1, embedding=[1.])]):
        with pytest.raises(ServiceError):
            checked_embeddings(rows, 2, profile)


class ProviderContractTests(AssistantCase):
    def setUp(self):
        super().setUp()
        self.provider.native_requests = []
        self.provider.mode = "ok"

    def switch(self, name):
        response = self.client.patch(self.base + "/settings", json={
            "provider": name, "chat_model": NATIVE_MODELS[name], "api_key": name + "-fixture"})
        assert response.status_code == 200
        assert response.json()["embedding_provider"] == "openrouter"

    def test_native_draft_version_usage_and_pin(self):
        self.go_live()
        self.client.put(self.base + "/tools/instructions", json={
            "name": "knowledge", "text": "Find return policies."}).raise_for_status()
        self.publish_ingestion.reset_mock()
        key = self.create_key()["key"]
        for name in NATIVE_MODELS:
            self.switch(name)
            reply = chat_result(self.client.post(self.base + "/chat", json={"question": "How long?"}))
            assert reply["citations"] and "30 days" in reply["answer"]
            tool = self.provider.native_requests[-1][1]["tools"][0]
            declaration = tool if name == "anthropic" else tool["functionDeclarations"][0]
            assert "Find return policies." in declaration["description"]
            assert self.client.post(self.base + "/versions", json=named()).status_code == 201
            assert self.respond(key).json()["citations"]
            with self.database() as db:
                rows = db.execute("""SELECT status, (quantities->>'input_tokens')::int,
                    (quantities->>'output_tokens')::int FROM usage_attempts
                    WHERE org_id=%s AND provider=%s""", (self.org_id, name)).fetchall()
                assert rows == [("completed", 50, 10)] * 4
            assert self.client.put(self.channel_url("api") + "/version", json={"version": 1}).status_code == 200
            assert self.respond(key).json()["version"] == 1
            assert self.client.put(self.channel_url("api") + "/version", json={"version": None}).status_code == 200
        assert len(self.provider.native_requests) == 8
        self.publish_ingestion.assert_not_called()

    def test_rejections_outage_and_invalid_calls(self):
        self.go_live()
        for name in NATIVE_MODELS:
            self.switch(name)
            for mode in ("blocked", "malformed", "timeout", "empty", "ok"):
                self.provider.mode = mode
                response = self.client.post(self.base + "/chat", json={"question": "How long?"})
                assert "private-provider-sentinel" not in response.text
                if mode in ("empty", "ok"):
                    assert chat_result(response)["status"] == ("no_answer" if mode == "empty" else "answered")
                else:
                    assert chat_frames(response)[-1]["type"] == "run.failed"
            for role in ("generator", "judge"):
                path = self.base + "/evaluations/settings"
                settings = self.client.get(path).json()
                settings.update({role + "_provider": name, role + "_model": NATIVE_MODELS[name]})
                assert self.client.patch(path, json=settings).status_code == 422
            assert self.client.patch(self.base + "/settings", json={
                "embedding_provider": name, "embedding_slot": "primary"}).status_code == 422
        with self.database() as db:
            assert db.execute("SELECT count(*) FROM messages WHERE org_id=%s", (self.org_id,)).fetchone() == (8,)

    def test_chat_only_setup_requires_explicit_evaluation_key_and_role(self):
        from support import org_setup

        for provider, model in NATIVE_MODELS.items():
            settings = dict(provider=provider, chat_model=model, api_key=provider + "-fixture")
            rejected = self.client.post("/api/v1/orgs", json=org_setup("Invalid", **settings))
            assert rejected.status_code == 422
            org = self.create_org(provider, **settings, embedding_provider="openai", embedding_slot="primary",
                                  embedding_api_key="independent")
            base = self.base_of(org)
            assert self.client.get(base + "/evaluations/settings").json()["judge_provider"] == "openai"
            assert self.client.get(base + "/settings").json()["provider"] == provider
            assert self.upload(org_id=org).status_code == 202
            assert self.provider.credentials[-1] == "Bearer independent"
            assert self.client.post(base + "/settings/test", json={
                "role": "embedding", "provider": provider, "slot": "primary"}).status_code == 422

    def test_invalid_keys_do_not_replace_saved_provider_or_dispatch(self):
        path = self.base + "/settings"
        saved = self.client.get(path).json()
        for name, model in NATIVE_MODELS.items():
            result = self.client.patch(path, json={"provider": name, "chat_model": model, "api_key": "rejected"})
            assert result.status_code == 422
            assert self.client.get(path).json() == saved
        assert not self.provider.native_requests
