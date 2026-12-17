from support import chat_result, chat_frames
from dataclasses import replace
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.core.providers import PROVIDERS
from app.application import create_app
from app.repositories.vector_repository import Target
from support import AppTestCase
from test_sources import ROOT, fixture_fetch


class OrganizationTests(AppTestCase):
    def test_create_list_rename_and_validate(self):
        second = self.create_org("Globex")
        listed = {org["id"]: org["name"] for org in self.client.get("/api/v1/orgs").json()}
        self.assertEqual(listed, {self.org_id: "Acme", second: "Globex"})
        renamed = self.client.patch(f"/api/v1/orgs/{second}", json={"name": "  Globex Corp  "})
        self.assertEqual((renamed.status_code, renamed.json()["name"]), (200, "Globex Corp"))
        self.assertEqual(self.client.post("/api/v1/orgs", json={"name": "   "}).status_code, 422)
        self.assertEqual(self.client.patch(f"/api/v1/orgs/{second}", json={"name": ""}).status_code, 422)

    def test_unknown_organization_is_not_found_on_every_tenant_route(self):
        base = self.base_of("missing")
        for method, path in (("get", "/documents"), ("get", "/sessions"), ("get", "/settings"), ("get", "/jobs"),
                             ("get", "/sources/websites"), ("get", "/evaluations/runs"), ("post", "/chat")):
            response = getattr(self.client, method)(base + path, **({"json": {"question": "Hi"}} if method == "post" else {}))
            self.assertEqual(response.status_code, 404, path)
        self.assertEqual(self.client.get("/api/v1/orgs/missing").status_code, 404)

    def test_a_new_organization_starts_with_the_default_settings(self):
        settings = self.client.get(f"{self.base}/settings").json()
        self.assertEqual((settings["embedding_model"], settings["chunk_size"], settings["chunk_overlap"]),
                         (self.settings.embedding_model, self.settings.chunk_size, self.settings.chunk_overlap))
        self.assertEqual(settings["chat_model"], PROVIDERS["openrouter"].default_model)
        self.assertIn("openai/text-embedding-3-large", settings["embedding_models"])

    def test_embedding_models_are_validated_and_chosen_per_organization(self):
        other = self.create_org("Globex")
        rejected = self.client.patch(f"{self.base}/settings", json={"embedding_model": "unknown/model"})
        self.assertEqual(rejected.status_code, 422)
        large = "openai/text-embedding-3-large"
        self.assertEqual(self.client.patch(f"{self.base_of(other)}/settings", json={"embedding_model": large}).status_code, 200)
        rebuild = self.publish_ingestion.call_args.args[-1]
        self.upload("policy.md", org_id=other)
        blocked = self.client.post(f"{self.base_of(other)}/chat", json={"question": "How long?"})
        self.assertEqual(chat_frames(blocked)[-1]["type"], "run.failed")
        self.services.ingestion_jobs.execute(other, rebuild)
        self.upload("policy.md")
        self.assertEqual(self.db.get_collection(f"org_{other}_draft").config.params.vectors.size, 3072)
        self.assertEqual(self.db.get_collection(self.draft).config.params.vectors.size, 1536)
        self.assertEqual(self.client.get(f"{self.base}/settings").json()["embedding_model"], self.settings.embedding_model)
        models = {body["model"] for path, body in self.provider.requests if path.endswith("/embeddings")}
        self.assertEqual(models, {large, self.settings.embedding_model})
        answer = self.client.post(f"{self.base_of(other)}/chat", json={"question": "How long?"})
        self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual(self.provider.requests[-2][1]["model"], large)


    def test_provider_switch_keeps_old_releases_using_their_original_provider_and_key(self):
        self.upload()
        self.assertEqual(self.client.post(f"{self.base}/releases").status_code, 201)
        self.assertEqual(self.client.patch(f"{self.base}/settings", json={"provider": "openai"}).status_code, 422)
        secret = "test-openai-key"
        response = self.client.patch(f"{self.base}/settings", json={
            "provider": "openai", "chat_model": "openai/gpt-5-mini", "api_key": secret,
            "embedding_provider": "openai", "embedding_slot": "primary",
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([key["provider"] for key in response.json()["credentials"]], ["openai", "openrouter"])
        self.assertNotIn(secret, response.text)
        self.assertIn("openai/gpt-5-mini", response.json()["chat_models"])
        with self.database() as db:
            keys = db.execute("SELECT provider, encrypted_key FROM provider_credentials WHERE org_id = %s", (self.org_id,)).fetchall()
        self.assertEqual(len(keys), 2)
        self.assertNotIn(secret, str(keys))
        jobs = self.services.ingestion_jobs
        jobs.execute(self.org_id, jobs.repository.queued_ids(self.org_id)[0])
        self.provider.requests.clear()
        self.provider.credentials.clear()
        for target in ("draft", "r1"):
            answer = self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": target})
            self.assertEqual(answer.status_code, 200, answer.text)
        self.assertEqual([body["model"] for _, body in self.provider.requests], [
            "gpt-5-mini", "text-embedding-3-small", "gpt-5-mini", PROVIDERS["openrouter"].default_model,
            "openai/text-embedding-3-small", PROVIDERS["openrouter"].default_model,
        ])
        self.assertEqual(self.provider.credentials, [f"Bearer {secret}"] * 3 + ["Bearer test-only"] * 3)
        other = self.create_org("Other")
        self.assertEqual([key["provider"] for key in self.client.get(f"{self.base_of(other)}/settings").json()["credentials"]], ["openrouter"])
        self.assertEqual(self.client.patch(f"{self.base_of(other)}/settings", json={"provider": "openai"}).status_code, 422)


class IsolationTests(AppTestCase):
    """Organization A can never read, write or retrieve organization B's data."""

    def setUp(self):
        super().setUp()
        self.other_id = self.create_org("Globex")
        self.other = self.base_of(self.other_id)
        self.upload("policy.md", b"Returns are accepted within 30 days.")
        self.upload("warranty.md", b"The warranty lasts for two years.", org_id=self.other_id)

    def test_documents_are_listed_and_changed_only_inside_their_organization(self):
        mine = self.client.get(f"{self.base}/documents").json()
        theirs = self.client.get(f"{self.other}/documents").json()
        self.assertEqual([d["filename"] for d in mine], ["policy.md"])
        self.assertEqual([d["filename"] for d in theirs], ["warranty.md"])
        document = mine[0]["id"]
        self.assertEqual(self.client.get(f"{self.other}/documents/{document}/attempts").status_code, 404)
        self.assertEqual(self.client.delete(f"{self.other}/documents/{document}").status_code, 404)
        self.assertEqual(len(self.client.get(f"{self.base}/documents").json()), 1)

    def test_the_same_file_in_two_organizations_is_two_documents(self):
        self.upload("policy.md", b"Returns are accepted within 30 days.", org_id=self.other_id)
        mine = self.client.get(f"{self.base}/documents").json()[0]
        theirs = next(d for d in self.client.get(f"{self.other}/documents").json() if d["filename"] == "policy.md")
        self.assertNotEqual(mine["id"], theirs["id"])
        self.assertEqual(self.client.delete(f"{self.other}/documents/{theirs['id']}").status_code, 204)
        self.assertEqual([d["id"] for d in self.client.get(f"{self.base}/documents").json()], [mine["id"]])
        self.assertEqual(self.db.count(self.draft).count, 1)

    def test_retrieval_and_chat_only_see_the_organizations_own_passages(self):
        vectors = self.services.vectors
        vector = [1.0] + [0.0] * 1535
        mine = vectors.search(self.org_id, Target.draft(), vector, 10)
        theirs = vectors.search(self.other_id, Target.draft(), vector, 10)
        self.assertEqual([c.filename for c in mine], ["policy.md"])
        self.assertEqual([c.filename for c in theirs], ["warranty.md"])
        self.assertEqual({p["filename"] for p in vectors.passages(self.org_id, Target.draft())}, {"policy.md"})
        answer = chat_result(self.client.post(f"{self.other}/chat", json={"question": "How long?"}))
        self.assertEqual({c["filename"] for c in answer["citations"]}, {"warranty.md"})
        context = self.provider.requests[-1][1]["messages"][-1]["content"]
        self.assertNotIn("Returns are accepted", context)

    def test_each_organization_writes_to_its_own_collection(self):
        names = {c.name for c in self.db.get_collections().collections}
        self.assertIn(f"org_{self.org_id}_draft", names)
        self.assertIn(f"org_{self.other_id}_draft", names)
        points, _ = self.db.scroll(self.draft)
        self.assertEqual({p.payload["filename"] for p in points}, {"policy.md"})

    def test_conversations_belong_to_one_organization(self):
        session_id = self.client.post(f"{self.base}/sessions", json={"title": "Mine"}).json()["id"]
        self.client.post(f"{self.base}/chat", json={"session_id": session_id, "question": "How long?"})
        self.assertEqual(self.client.get(f"{self.other}/sessions").json(), [])
        self.assertEqual(self.client.get(f"{self.other}/sessions/{session_id}").status_code, 404)
        self.assertEqual(self.client.get(f"{self.other}/sessions/{session_id}/messages").status_code, 404)
        self.assertEqual(self.client.patch(f"{self.other}/sessions/{session_id}", json={"title": "x"}).status_code, 404)
        self.assertEqual(self.client.delete(f"{self.other}/sessions/{session_id}").status_code, 404)
        self.assertEqual(self.client.post(f"{self.other}/chat", json={"session_id": session_id, "question": "Hi"}).status_code, 404)
        self.assertEqual(len(self.client.get(f"{self.base}/sessions/{session_id}/messages").json()), 2)

    def test_settings_are_independent(self):
        self.client.patch(f"{self.base}/settings", json={"chunk_size": 300, "chunk_overlap": 30, "chat_model": "test/custom"})
        other = self.client.get(f"{self.other}/settings").json()
        self.assertEqual((other["chunk_size"], other["chat_model"]), (self.settings.chunk_size, PROVIDERS["openrouter"].default_model))

    def test_website_sources_and_discoveries_are_not_shared(self):
        with patch("app.services.website_crawler.fetch", side_effect=fixture_fetch):
            sources = f"{self.base}/sources/websites"
            source_id = self.client.post(sources, json={"websites": [{"url": ROOT}]}).json()["source_ids"][0]
            discovery_id = self.client.post(f"{sources}/discoveries", json={"url": ROOT, "page_limit": 3}).json()["discovery_id"]
        theirs = f"{self.other}/sources/websites"
        self.assertEqual(self.client.get(theirs).json(), [])
        self.assertEqual(self.client.get(f"{theirs}/{source_id}").status_code, 404)
        self.assertEqual(self.client.delete(f"{theirs}/{source_id}").status_code, 404)
        self.assertEqual(self.client.post(f"{theirs}/{source_id}/retry").status_code, 404)
        self.assertEqual(self.client.get(f"{theirs}/discoveries/{discovery_id}").status_code, 404)
        self.assertEqual([j["title"] for j in self.client.get(f"{self.other}/jobs").json()], ["warranty.md"])
        self.assertEqual(self.client.post(f"{self.other}/jobs/{discovery_id}/retry").status_code, 404)

    def test_evaluations_are_scoped_to_the_organization(self):
        service = self.services.evaluations
        # This test claims its own job. Do not also enqueue it for an independent worker.
        publish = self.enterContext(patch.object(service, "publish"))
        document = self.client.get(f"{self.base}/documents").json()[0]
        evaluations = f"{self.base}/evaluations"
        ids = self.client.post(f"{evaluations}/datasets", json={"document_id": document["id"]}).json()
        candidate = [dict(question="How long?", reference_answer="30 days.", kind="answer", review_status="pending",
                          evidence=[dict(text="Returns are accepted within 30 days.", page=None, chunk=1)])]
        job = service.repository.claim(self.org_id, ids["job_id"])
        with patch.object(service.adapter, "generate", return_value=candidate):
            service.process(job)
        case = self.client.get(f"{evaluations}/datasets/{ids['dataset_id']}/cases").json()[0]
        theirs = f"{self.other}/evaluations"
        self.assertEqual(self.client.get(f"{theirs}/datasets").json(), [])
        self.assertEqual(self.client.get(f"{theirs}/datasets/{ids['dataset_id']}").status_code, 404)
        self.assertEqual(self.client.get(f"{theirs}/datasets/{ids['dataset_id']}/cases").status_code, 404)
        self.assertEqual(self.client.get(f"{theirs}/cases").json()["total"], 0)
        self.assertEqual(self.client.delete(f"{theirs}/cases/{case['id']}").status_code, 404)
        body = {k: v for k, v in case.items() if k not in ("id", "dataset_id", "org_id")}
        self.assertEqual(self.client.patch(f"{theirs}/cases/{case['id']}", json=body).status_code, 404)
        self.assertEqual(self.client.post(f"{theirs}/datasets", json={"document_id": document["id"]}).status_code, 404)
        self.assertEqual(self.client.post(f"{theirs}/runs", json={"dataset_id": ids["dataset_id"]}).status_code, 404)
        self.assertEqual(self.client.get(f"{theirs}/jobs/{ids['job_id']}").status_code, 404)
        self.assertEqual(self.client.post(f"{self.other}/jobs/{ids['job_id']}/retry").status_code, 404)
        self.assertEqual(self.client.get(f"{theirs}/index?document_id={document['id']}").status_code, 404)
        self.assertEqual(self.client.get(f"{theirs}/passages?document_id={document['id']}").status_code, 404)
        self.client.patch(f"{theirs}/settings", json={**self.client.get(f"{theirs}/settings").json(), "question_count": 3})
        self.assertEqual(self.client.get(f"{evaluations}/settings").json()["question_count"], 25)
        publish.assert_called_once_with(self.org_id, ids["job_id"])
