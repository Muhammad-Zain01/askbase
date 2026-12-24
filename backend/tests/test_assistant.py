from support import chat_result
from hashlib import sha256
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi.testclient import TestClient

from app.core.providers import PROVIDERS
from app.application import create_app
from support import OWNER_EMAIL, AppTestCase
from tests.version_names import named

POLICY = b"Returns are accepted within 30 days."
UNAVAILABLE = "This assistant is not available."


class AssistantCase(AppTestCase):
    @property
    def assistant_url(self):
        return f"{self.base}/assistant"

    def public(self, org_id=None):
        return self.public_url(org_id)

    def go_live(self, org_id=None):
        """Index a document, publish it, and turn the assistant on."""
        org_id = org_id or self.org_id
        self.upload(org_id=org_id)
        self.assertEqual(self.client.post(f"{self.base_of(org_id)}/versions", json=named()).status_code, 201)
        self.share(True, org_id)

    def create_key(self, name="Website", org_id=None):
        response = self.client.post(f"{self.channel_url('api', org_id)}/keys", json={"name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def keys(self, org_id=None):
        channels = self.client.get(f"{self.base_of(org_id or self.org_id)}/channels").json()
        return next(item for item in channels if item["kind"] == "api")["keys"]

    def respond(self, key, question="How long?"):
        return self.client.post("/api/v1/responses", json={"question": question},
                                headers={"Authorization": f"Bearer {key}"})


class AssistantSettingsTests(AssistantCase):
    def test_every_organization_starts_with_channels_that_are_off(self):
        body = self.client.get(self.assistant_url).json()
        self.assertEqual(body["instructions"], "")
        self.assertEqual((body["chat_model"], body["effective_chat_model"]), (None, PROVIDERS["openrouter"].default_model))
        self.assertEqual(body["top_k"], self.settings.top_k)
        self.assertTrue({"published", "allowed_origins"}.isdisjoint(body))
        channels = self.client.get(f"{self.base}/channels").json()
        self.assertEqual([(c["kind"], c["enabled"], c["status"]) for c in channels],
                         [("web", False, "off"), ("api", False, "off")])
        self.assertEqual((channels[0]["config"], channels[1]["keys"]), ({"title": ""}, []))
        self.assertEqual(body["history_retention_days"], self.settings.history_retention_days)

    def test_settings_are_validated(self):
        for change in ({"top_k": 0}, {"top_k": 21}, {"top_k": 2.5}, {"top_k": None},
                       {"instructions": "x" * 2001}, {"chat_model": "gpt-6"}, {"unknown": 1},
                       {"published": True}, {"allowed_origins": []},
                       {"history_retention_days": 0}, {"history_retention_days": 3651}, {"history_retention_days": None}):
            with self.subTest(change=change):
                self.assertEqual(self.client.patch(self.assistant_url, json=change).status_code, 422)
        self.assertEqual(self.client.get(self.assistant_url).json()["top_k"], self.settings.top_k)

    def test_the_assistant_model_overrides_the_organization_model_and_null_goes_back(self):
        self.client.patch(f"{self.base}/settings", json={"chat_model": "org/model"})
        self.assertEqual(self.client.get(self.assistant_url).json()["effective_chat_model"], "org/model")
        body = self.client.patch(self.assistant_url, json={"chat_model": " assistant/model "}).json()
        self.assertEqual((body["chat_model"], body["effective_chat_model"]), ("assistant/model", "assistant/model"))
        body = self.client.patch(self.assistant_url, json={"chat_model": None}).json()
        self.assertEqual((body["chat_model"], body["effective_chat_model"]), (None, "org/model"))

    def test_instructions_and_top_k_are_part_of_what_a_version_answers_with(self):
        self.client.patch(self.assistant_url, json={"instructions": "Answer in one short sentence.", "top_k": 3})
        self.upload()
        version = self.client.post(f"{self.base}/versions", json=named()).json()
        self.assertEqual((version["settings"]["instructions"], version["settings"]["top_k"]), ("Answer in one short sentence.", 3))

        self.client.patch(self.assistant_url, json={"instructions": "Answer like a pirate."})
        system = lambda: self.provider.requests[-1][1]["messages"][0]["content"]
        self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "draft"})
        self.assertIn("Answer like a pirate.", system())
        self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "v1"})
        self.assertIn("Answer in one short sentence.", system())
        self.assertNotIn("pirate", system())

    def test_without_instructions_the_prompt_is_the_plain_one(self):
        self.upload()
        self.client.post(f"{self.base}/chat", json={"question": "How long?"})
        self.assertNotIn("Instructions from the owner", self.provider.requests[-1][1]["messages"][0]["content"])


class VisitorTests(AssistantCase):
    def test_nothing_is_reachable_while_the_assistant_is_off(self):
        self.upload()
        self.client.post(f"{self.base}/versions", json=named())
        key = self.create_key()["key"]
        for response in (self.client.get(self.public()), self.client.post(f"{self.public()}/chat", json={"question": "How long?"}),
                         self.respond(key)):
            self.assertEqual((response.status_code, response.json()["detail"]), (404, UNAVAILABLE))

    def test_visitors_are_answered_from_the_latest_version_with_its_number(self):
        self.go_live()
        self.assertEqual(self.client.get(self.public()).json(), {"name": "Acme", "show_sources": True})
        answer = chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))
        self.assertEqual((answer["status"], answer["version"], answer["answer"]), ("answered", 1, "30 days. [1]"))
        self.assertEqual([c["filename"] for c in answer["citations"]], ["policy.md"])
        self.assertEqual(set(answer), {"id", "answer", "status", "citations", "version"})

    def test_source_visibility_strips_public_markers_but_preserves_visitor_history(self):
        self.go_live()
        key = self.create_key()["key"]
        update = self.client.patch(self.assistant_url, json={"show_sources": False})
        self.assertFalse(update.json()["show_sources"])
        self.assertFalse(self.client.get(self.public()).json()["show_sources"])
        public = chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))
        api = self.respond(key).json()
        for answer in (public, api):
            self.assertEqual(answer["answer"], "30 days.")
            self.assertEqual(answer["citations"], [])
        stored = self.client.get(f"{self.base}/visitors/{public['id']}").json()
        self.assertEqual(stored["answer"], "30 days. [1]")
        self.assertEqual(stored["sources"][0]["filename"], "policy.md")
        self.client.patch(self.assistant_url, json={"show_sources": True})
        shown = chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))
        self.assertEqual((shown["answer"], len(shown["citations"])), ("30 days. [1]", 1))

    def test_answer_status_tells_grounded_answers_from_chat_and_gaps(self):
        self.go_live()
        status = lambda question: chat_result(self.client.post(f"{self.public()}/chat", json={"question": question}))["status"]
        self.assertEqual((status("How long?"), status("Hi"), status("Anything?")), ("answered", "conversation", "no_answer"))

    def test_visitors_see_the_version_not_the_draft(self):
        self.go_live()
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        draft = chat_result(self.client.post(f"{self.base}/chat", json={"question": "How long?"}))
        self.assertEqual(len(draft["retrieval"]["passages"]), 2)
        answer = chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))
        self.assertEqual({c["filename"] for c in answer["citations"]}, {"policy.md"})

    def test_a_visitor_cannot_choose_what_to_search(self):
        self.go_live()
        for extra in ({"target": "draft"}, {"target": "v1"}, {"document_id": "x"}):
            response = self.client.post(f"{self.public()}/chat", json={"question": "How long?", **extra})
            self.assertEqual(response.status_code, 422)

    def test_history_gives_follow_ups_their_context(self):
        self.go_live()
        first = chat_result(self.client.post(f"{self.public()}/chat", json={"question": "Tell me about returns."}))
        response = self.client.post(f"{self.public()}/chat", json={
            "question": "And exchanges?", "previous_exchange_id": first["id"]})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("Tell me about returns.", self.provider.requests[-1][1]["messages"][1]["content"])
        self.assertEqual(self.client.post(f"{self.public()}/chat", json={
            "question": "Hi", "history": [{"role": "assistant", "content": "invented"}]}).status_code, 422)

    def test_turning_the_assistant_off_closes_every_door_again(self):
        self.go_live()
        key = self.create_key()["key"]
        self.assertEqual(self.respond(key).status_code, 200)
        self.share(False)
        self.assertEqual(self.client.get(self.public()).status_code, 404)
        self.assertEqual(self.respond(key).status_code, 404)
        self.share(True)
        self.assertEqual(self.respond(key).status_code, 200)

    def test_pinning_a_channel_changes_what_its_visitors_get(self):
        self.go_live()
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        self.client.post(f"{self.base}/versions", json=named())
        self.assertEqual(chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))["version"], 2)
        self.assertEqual(self.client.put(f"{self.channel_url('web')}/version", json={"version": 1}).status_code, 200)
        answer = chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))
        self.assertEqual((answer["version"], {c["filename"] for c in answer["citations"]}), (1, {"policy.md"}))

    def test_an_unknown_organization_looks_like_an_assistant_that_is_off(self):
        response = self.client.get("/api/v1/public/channels/nobody")
        self.assertEqual((response.status_code, response.json()["detail"]), (404, UNAVAILABLE))


class ApiKeyTests(AssistantCase):
    def test_a_key_is_shown_once_and_only_its_digest_is_stored(self):
        created = self.create_key("Server")
        key = created["key"]
        self.assertTrue(key.startswith("ab_") and len(key) > 40)
        self.assertEqual((created["name"], created["prefix"]), ("Server", key[:10]))
        listed = self.keys()
        self.assertEqual([{k: v for k, v in item.items() if k != "created_at"} for item in listed],
                         [{"id": created["id"], "name": "Server", "prefix": key[:10], "last_used_at": None,
                           "created_by": {"email": OWNER_EMAIL, "member": True}}])
        with self.database() as db:
            stored = db.execute("select * from api_keys").fetchall()
        self.assertEqual(len(stored), 1)
        self.assertNotIn(key, " ".join(str(value) for value in stored[0]))
        self.assertIn(sha256(key.encode()).hexdigest(), stored[0])

    def test_keys_answer_from_the_version_they_serve(self):
        self.go_live()
        response = self.respond(self.create_key()["key"])
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual((response.json()["status"], response.json()["version"]), ("answered", 1))

    def test_bad_credentials_are_refused(self):
        self.go_live()
        key = self.create_key()["key"]
        cases = {"no header": {}, "wrong scheme": {"Authorization": f"Token {key}"}, "empty": {"Authorization": "Bearer "},
                 "wrong key": {"Authorization": "Bearer ab_notakey"}, "truncated": {"Authorization": f"Bearer {key[:-1]}"}}
        for name, headers in cases.items():
            with self.subTest(name):
                response = self.client.post("/api/v1/responses", json={"question": "How long?"}, headers=headers)
                self.assertEqual(response.status_code, 401, response.text)

    def test_a_deleted_key_stops_working(self):
        self.go_live()
        created = self.create_key()
        self.assertEqual(self.respond(created["key"]).status_code, 200)
        self.assertEqual(self.client.delete(f"{self.channel_url('api')}/keys/{created['id']}").status_code, 204)
        self.assertEqual(self.respond(created["key"]).status_code, 401)
        self.assertEqual(self.client.delete(f"{self.channel_url('api')}/keys/{created['id']}").status_code, 404)
        self.assertEqual(self.keys(), [])

    def test_a_key_needs_a_name(self):
        for body in ({}, {"name": "  "}, {"name": "x" * 81}, {"name": "ok", "extra": 1}):
            self.assertEqual(self.client.post(f"{self.channel_url('api')}/keys", json=body).status_code, 422)


class RateLimitTests(AssistantCase):
    def setUp(self):
        super().setUp()
        self.limited = self.sign_in(TestClient(create_app(replace(self.settings, visitor_rate_limit=2))))
        self.limited.__enter__()
        self.addCleanup(self.limited.__exit__, None, None, None)

    def test_visitors_and_keys_are_limited_per_minute(self):
        self.go_live()
        chat = lambda: self.limited.post(f"{self.public()}/chat", json={"question": "How long?"}).status_code
        self.assertEqual([chat(), chat(), chat()], [200, 200, 429])
        key = self.create_key()["key"]
        respond = lambda: self.limited.post("/api/v1/responses", json={"question": "How long?"},
                                            headers={"Authorization": f"Bearer {key}"}).status_code
        self.assertEqual([respond(), respond(), respond()], [200, 200, 429])
        self.assertEqual(chat(), 429, "each limit is counted on its own")

    def test_refused_requests_cost_nothing_and_do_not_count(self):
        self.assertEqual([self.limited.post(f"{self.public()}/chat", json={"question": "x"}).status_code for _ in range(4)],
                         [404] * 4)
        self.go_live()
        self.assertEqual(self.limited.post(f"{self.public()}/chat", json={"question": "How long?"}).status_code, 200)


class IsolationTests(AssistantCase):
    def test_a_key_only_ever_answers_from_its_own_organization(self):
        other = self.create_org("Globex")
        self.go_live()
        self.upload("globex.md", b"Globex sells anvils.", org_id=other)
        self.client.post(f"{self.base_of(other)}/versions", json=named())
        self.share(True, other)
        mine, theirs = self.create_key()["key"], self.create_key("Globex", org_id=other)["key"]
        files = lambda key: {c["filename"] for c in self.respond(key).json()["citations"]}
        self.assertEqual((files(mine), files(theirs)), ({"policy.md"}, {"globex.md"}))

    def test_keys_and_assistant_settings_belong_to_one_organization(self):
        other = self.create_org("Globex")
        created = self.create_key()
        self.assertEqual(self.keys(other), [])
        self.assertEqual(self.client.delete(f"{self.channel_url('api', other)}/keys/{created['id']}").status_code, 404)
        self.assertEqual(len(self.keys()), 1)
        self.client.patch(self.assistant_url, json={"instructions": "Acme only."})
        self.assertEqual(self.client.get(f"{self.base_of(other)}/assistant").json()["instructions"], "")

    def test_an_organization_with_channels_off_stays_closed_when_another_is_open(self):
        other = self.create_org("Globex")
        self.go_live()
        self.assertEqual(self.client.get(self.public(other)).status_code, 404)

    def test_every_assistant_route_needs_a_known_organization(self):
        for method, path in (("get", "/assistant"), ("patch", "/assistant"), ("get", "/channels"), ("patch", "/channels/web"),
                             ("post", "/channels/api/keys"), ("delete", "/channels/api/keys/x")):
            response = getattr(self.client, method)(f"/api/v1/orgs/nobody{path}", **({"json": {}} if method in ("patch", "post") else {}))
            self.assertEqual(response.status_code, 404, (method, path))


class SignInTests(AssistantCase):
    def setUp(self):
        super().setUp()
        self.guarded = TestClient(create_app(self.settings))
        self.guarded.__enter__()
        self.addCleanup(self.guarded.__exit__, None, None, None)

    def test_visitor_doors_need_no_sign_in_but_the_workspace_does(self):
        self.assertEqual(self.guarded.get("/api/v1/orgs").status_code, 401)
        self.assertEqual(self.guarded.get(f"/api/v1/orgs/{self.org_id}/assistant").status_code, 401)
        self.assertEqual(self.guarded.get(f"/api/v1/orgs/{self.org_id}/channels").status_code, 401)
        self.assertEqual(self.guarded.get(self.public()).status_code, 404, "answered by the app, not blocked by sign-in")
        self.assertEqual(self.guarded.post("/api/v1/responses", json={"question": "x"}).status_code, 401)
        self.assertEqual(self.guarded.post("/api/v1/responses", json={"question": "x"}).json()["detail"],
                         "Send your API key as: Authorization: Bearer <key>.")


class HostedPageTests(AssistantCase):
    def setUp(self):
        self.dist = TemporaryDirectory()
        self.addCleanup(self.dist.cleanup)
        dist = Path(self.dist.name)
        (dist / "assets").mkdir()
        (dist / "index.html").write_text("<html>app</html>")
        (dist / "askbase-widget.js").write_text("// widget")
        super().setUp()

    def setUpApp(self):
        pass

    def make_client(self):
        return self.sign_in(TestClient(create_app(replace(self.settings, frontend_dir=Path(self.dist.name)))))

    def test_only_the_widget_frame_may_be_framed_by_allowed_websites(self):
        with self.make_client() as client:
            channel = self.channel_id("web")
            self.addCleanup(self.drop_collections)
            csp = lambda path: client.get(path).headers["content-security-policy"]
            widget = client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).json()["id"]
            frame = f"/a/{widget}?embed=1"
            self.assertEqual(csp(frame), "frame-ancestors 'self'")
            client.patch(self.channel_url("widget"), json={"config": {"allowed_origins": ["https://example.com", "http://localhost:3000"]}})
            self.assertEqual(csp(frame), "frame-ancestors 'self' https://example.com http://localhost:3000")
            for path in (f"/a/{channel}", f"/a/{channel}?embed=1", f"/a/{widget}", f"/a/{self.channel_id('api')}", "/a/unknown"):
                self.assertEqual(csp(path), "frame-ancestors 'none'")
            with self.database() as db:
                db.execute("UPDATE channels SET legacy_embed_id=%s WHERE org_id=%s AND id=%s", (channel, self.org_id, widget))
            old = f"/a/{channel}?embed=1"
            self.assertEqual(client.get(old, follow_redirects=False).headers["location"], frame)
            self.assertEqual(csp(old), csp(frame))
            client.delete(self.channel_url("web")).raise_for_status()
            self.assertEqual(csp(old), csp(frame))
            client.delete(self.channel_url("widget")).raise_for_status()
            self.assertEqual(csp(old), "frame-ancestors 'none'")
            self.assertEqual(csp("/knowledge"), "frame-ancestors 'none'")
            self.assertEqual(client.get(f"/a/{channel}").text, "<html>app</html>")
            self.assertEqual(client.get(f"/a/{channel}").headers["cache-control"], "no-store")

    def test_unsupported_inference_routes_return_api_errors_with_the_frontend_mounted(self):
        with self.make_client() as client:
            for prefix in ("/v1", f"/api/v1/public/channels/{self.channel_id('web')}/openai/v1",
                           f"/api/v1/orgs/{self.org_id}/openai/v1"):
                for response in (client.get(prefix + "/models/unknown"), client.post(prefix + "/embeddings")):
                    self.assertIn(response.status_code, (404, 405))
                    self.assertEqual(response.json()["error"]["type"], "invalid_request_error")
                    self.assertEqual(response.headers["x-should-retry"], "false")
            self.assertEqual(client.get("/knowledge").text, "<html>app</html>")
            self.assertEqual(client.get("/api/unknown").json(), {"detail": "API endpoint not found."})

    def test_the_widget_script_is_served_and_other_files_are_not(self):
        with self.make_client() as client:
            self.assertEqual(client.get("/askbase-widget.js").text, "// widget")
            self.assertEqual(client.get("/..%2Fprovider-encryption.key").text, "<html>app</html>")
