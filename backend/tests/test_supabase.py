from time import time
import json
from unittest.mock import patch

import httpx

from support import AppTestCase

TOKEN = "ab1_" + "0" * 64
PROJECT = "https://abcdefghijklmnopqrst.supabase.co"
BODY = dict(name="Operations", kind="supabase", shared=True, url=PROJECT, binding="tenant-one", token=TOKEN)


class SupabaseCase(AppTestCase):
    def setUp(self):
        super().setUp()
        self.path = self.base + "/tools/connectors"
        self.gateway = self.services.tools.supabase
        self.gateway.enabled = True
        self.calls = []
        self.binding = BODY["binding"]
        self.enterContext(patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]))
        self.enterContext(patch("app.tools.outbound.httpx.AsyncHTTPTransport",
                                side_effect=lambda **_: httpx.MockTransport(self.respond)))

    def respond(self, request):
        data = json.loads(request.content)
        self.calls.append(data)
        assert request.url.path == "/functions/v1/askbase-v1"
        assert request.headers["authorization"] == "Bearer " + TOKEN
        return httpx.Response(200, json=dict(protocol=1, binding=self.binding, project=data["project"],
                                              org=self.org_id, data=self.response(data)))

    def response(self, data):
        assert data["op"] == "inspect"
        return {"count": 0, "schema": "askbase"}

    def connect(self, **kwargs):
        response = self.client.post(self.path, json=dict(BODY, **kwargs))
        assert response.status_code == 201, response.text
        assert TOKEN not in response.text
        return response.json()["connector"]

    def test_connection(self):
        self.gateway.enabled = False
        assert self.client.post(self.path, json=BODY).status_code == 403
        self.gateway.enabled = True
        for url in (PROJECT + "/path", PROJECT + "?token", "https://127.0.0.1", PROJECT + ".example.org"):
            assert self.client.post(self.path, json=dict(BODY, url=url)).status_code == 422
        assert not self.calls
        assert self.client.post(self.path + "/test", json=BODY).json() == {"count": 0}
        assert self.client.get(self.base + "/tools").json()["connectors"] == []
        item = self.connect()
        assert item["object_count"] == 0 and not item["tools"]
        self.connect(name="Other", url="https://zyxwvutsrqponmlkjihg.supabase.co")
        path = self.path + "/" + item["id"]
        old = self.gateway.records.get(self.org_id, item["id"])
        assert TOKEN not in old.encrypted_token
        self.binding = "mismatch"
        assert self.client.put(path + "/credentials", json={"token": TOKEN}).status_code == 409
        assert self.gateway.records.get(self.org_id, item["id"]).encrypted_token == old.encrypted_token
        self.binding = BODY["binding"]
        assert self.client.put(path + "/credentials", json={"token": TOKEN}).status_code == 204
        assert self.gateway.records.get(self.org_id, item["id"]).gateway != old.gateway
        foreign = self.base_of(self.create_org("Other")) + "/tools/connectors/" + item["id"]
        assert self.client.delete(foreign).status_code == 404
        assert self.client.delete(path).status_code == 204
        assert len(self.calls) == 5

    def setup_builder(self):
        from supabase_fixture import Gateway
        self.response = Gateway()
        self.item = self.connect()
        self.root = self.path + "/" + self.item["id"]
        self.operations = self.root + "/operations"

    def save(self, spec):
        response = self.client.post(self.operations, json=dict(revision=self.item["revision"], spec=spec))
        assert response.status_code == 201, response.text
        self.item["revision"] = response.json()["revision"]
        return response.json()["name"]

    def test_discovery(self):
        from supabase_fixture import target
        self.setup_builder()
        self.response.objects = [target(identifier=str(i)) for i in range(101)]
        path = self.root + "/objects"
        page = self.client.get(path).json()
        assert len(page["objects"]) == 100
        assert self.client.get(path).json() == page and len(self.calls) == 2
        last = self.client.get(path, params=dict(offset=100, revision=page["revision"])).json()
        assert len(last["objects"]) == 1 and len(self.calls) == 3
        self.response.objects = [target()]
        assert self.client.get(path + "?force=true").json()["new"] == ["123"]
        foreign = self.base_of(self.create_org("Elsewhere")) + "/tools/connectors/" + self.item["id"]
        assert self.client.get(foreign + "/objects").status_code == 404
        assert len(self.calls) == 4

    def test_builder(self):
        from supabase_fixture import specification
        self.setup_builder()
        rev = self.item["revision"]
        spec = specification()
        body = dict(revision=rev, spec=spec)
        result = self.client.post(self.operations + "/preview", json=body)
        assert result.json()["rows"] == [{"reference": "ABC"}]
        assert self.calls[-1]["filters"] == [{"name": "status", "op": "eq", "value": "open"}]
        for invalid in [specification(fields=["private"]), specification("count", mappings=[]),
                        specification("update", members=True), specification(limit=21)]:
            assert self.client.post(self.operations, json=dict(body, spec=invalid)).status_code == 422
        first = self.save(spec)
        assert self.client.post(self.operations, json=body).status_code == 409
        self.save(specification("count", label="Open total"))
        self.response.objects[0]["columns"][0]["type"] = "uuid"
        self.client.get(self.root + "/objects?force=true").raise_for_status()
        row = self.gateway.records.get(self.org_id, self.item["id"])
        assert row.gateway["stale"] == [first] and not row.enabled
        assert "ABC" not in str(row.definitions)
        assert self.client.get(self.operations + "/" + first).json()["label"] == spec["label"]
        assert self.client.delete(self.operations + "/" + first + "?revision=" + row.revision).status_code == 200

    def enable(self, action, **values):
        from supabase_fixture import specification
        name = self.save(specification(action, **values))
        result = self.client.patch(self.root, json=dict(name=name, revision=self.item["revision"],
                                                        enabled=True, reviewed=True))
        assert result.status_code == 204, result.text
        self.item = self.client.get(self.base + "/tools").json()["connectors"][0]
        return next(t for t in self.item["tools"] if t["name"] == name)

    def test_read_and_freeze(self):
        from support import call, final, chat_result
        from app.schemas.version import ToolChoice
        from app.core.errors import ServiceError
        import pytest
        self.setup_builder()
        tool = self.enable("select")
        self.provider.scripts["Check"] = [call(tool["model_name"]), final("ABC [1]", [1])]
        result = chat_result(self.client.post(self.base + "/chat", json={"question": "Check"}))
        assert "ABC" in result["citations"][0]["text"]
        assert self.calls[-1]["op"] == "execute"
        choice = dict(connector_id=self.item["id"], name=tool["name"])
        freeze = self.services.versions.freezer.freeze
        with pytest.raises(ServiceError):
            freeze(self.org_id, ToolChoice(operations=[choice]))
        selected = ToolChoice(operations=[dict(choice, review=tool["review"])])
        saved = freeze(self.org_id, selected)
        assert TOKEN not in str(saved)
        assert self.client.put(self.root + "/access", json=dict(revision=self.item["revision"], suspended=True)).status_code == 204
        with pytest.raises(ServiceError):
            freeze(self.org_id, selected)
        assert sum(c["op"] == "execute" for c in self.calls) == 1

    headers = {"origin": "http://127.0.0.1:61500", "host": "127.0.0.1:61500", "x-askbase-review": "e" * 64}

    def propose(self, tool):
        from support import call, chat_result
        self.provider.scripts["Submit open"] = [call(tool["model_name"], status="open")]
        chat = self.base + "/chat"
        # The test client keeps its cookie for testserver.
        result = self.client.post(chat, headers=self.headers, json={"question": "Submit open"})
        assert self.headers["x-askbase-review"] not in result.text
        data = chat_result(result)
        assert "Nothing has been sent" in data["answer"]
        return chat + "/actions/" + data["review_id"]

    def test_confirm_once(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        self.setup_builder()
        tool = self.enable("insert")
        path = self.propose(tool)
        assert not self.response.receipts
        assert self.client.post(path, json={"action": "review"}).status_code == 404
        assert self.client.post(path, headers=self.headers, json={"action": "review", "args": {}}).status_code == 422
        review = self.client.post(path, headers=self.headers, json={"action": "review"})
        assert review.headers["cache-control"] == "no-store"
        assert review.json()["values"] == {"status": "open"}
        assert self.client.post(path, headers=self.headers, json={"action": "confirm"}).status_code == 403
        confirm = dict(action="confirm", approval=review.json()["approval"])
        barrier = Barrier(2)

        def send(_):
            barrier.wait(5)
            return self.client.post(path, headers=self.headers, json=confirm)

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(send, range(2)))
        assert any(r.json().get("status") == "completed" for r in results), [r.text for r in results]
        assert len(self.response.receipts) == 1
        assert self.client.post(path, headers=self.headers, json={"action": "status"}).json()["rows"] == [{"reference": "ABC"}]

    def test_cancel_or_suspend(self):
        self.setup_builder()
        tool = self.enable("rpc")
        for cancel in [True, False]:
            path = self.propose(tool)
            review = self.client.post(path, headers=self.headers, json={"action": "review"}).json()
            if cancel:
                self.client.post(path, headers=self.headers, json={"action": "cancel"}).raise_for_status()
            else:
                self.client.put(self.root + "/access", json=dict(revision=self.item["revision"], suspended=True)).raise_for_status()
            result = self.client.post(path, headers=self.headers, json=dict(action="confirm", approval=review["approval"]))
            assert result.status_code == 409 or result.json().get("status") == "declined"
            assert not self.response.receipts

    def test_lost_response_checks_receipt_without_replay(self):
        self.setup_builder()
        path = self.propose(self.enable("insert"))
        approval = self.client.post(path, headers=self.headers, json={"action": "review"}).json()["approval"]
        original = self.response

        def loss(data):
            original(data)
            raise httpx.ReadTimeout("sent")

        self.response = loss
        confirm = dict(action="confirm", approval=approval)
        assert self.client.post(path, headers=self.headers, json=confirm).json()["status"] == "unknown"
        self.response = original
        assert self.client.post(path, headers=self.headers, json=confirm).json()["status"] == "unknown"
        assert self.client.post(path, headers=self.headers, json={"action": "status"}).json()["status"] == "completed"
        assert [c["op"] for c in self.calls].count("execute") == 1

    def test_expired(self):
        self.setup_builder()
        path = self.propose(self.enable("insert"))
        with patch("app.repositories.supabase_repository.time", return_value=time() + 310):
            self.services.tools.actions.records.expire(self.org_id)
        assert self.client.post(path, headers=self.headers, json={"action": "review"}).json()["status"] == "expired"
        with self.database() as db:
            assert db.execute("select encrypted, approval from supabase_actions where org_id=%s",
                              (self.org_id,)).fetchone() == (None, None)
        assert not self.response.receipts

    def test_split_preserves_only_previous_review_and_keeps_confirmations_separate(self):
        from postgres import migrate_to
        from support import call, chat_result
        from supabase_fixture import specification
        import pytest

        self.setup_builder()
        self.upload()
        web = self.channel_id("web")
        tool = self.enable("insert", channels=[web], public_review=True)
        choice = dict(connector_id=self.item["id"], name=tool["name"], review=tool["review"])
        self.client.post(self.base + "/versions", json=dict(name="A", tools=dict(operations=[choice]))).raise_for_status()
        self.share()
        # Reconstruct a pre-upgrade installation, including a colliding channel name.
        with self.database() as db:
            db.execute("""INSERT INTO channels (org_id,id,kind,name,enabled,config,state,updated_at,legacy_embed_id)
                          SELECT org_id,md5(id),'widget','Existing',enabled,
                            '{"allowed_origins":["https://example.org"],"welcome":"","autofocus":true}','{}',updated_at,id
                          FROM channels WHERE org_id=%s AND kind='web'""", (self.org_id,))
            db.execute("UPDATE channels SET name='Web chat · Widget' WHERE org_id=%s AND kind='api'", (self.org_id,))
            frozen = db.execute("SELECT tools::text FROM versions WHERE org_id=%s", (self.org_id,)).fetchone()
            # Only pg_0008 can represent this grant as a single combined audience.
            definitions, = db.execute("SELECT definitions::text FROM draft_connectors WHERE org_id=%s AND id=%s",
                                      (self.org_id, self.item["id"])).fetchone()
            db.execute("UPDATE draft_connectors SET definitions='{}' WHERE org_id=%s AND id=%s",
                       (self.org_id, self.item["id"]))
        migrate_to(self.engine, "pg_0008", downgrade=True)
        with self.database() as db:
            db.execute("UPDATE draft_connectors SET definitions=%s::json WHERE org_id=%s AND id=%s",
                       (definitions, self.org_id, self.item["id"]))
            db.execute("UPDATE channels SET version_pin=1,instructions='Prior' WHERE org_id=%s AND id=%s", (self.org_id, web))
        migrate_to(self.engine, "head")
        with self.database() as db:
            assert db.execute("SELECT tools::text FROM versions WHERE org_id=%s", (self.org_id,)).fetchone() == frozen
        rows = self.client.get(self.base + "/channels").json()
        widget = next(c for c in rows if c["kind"] == "widget")
        assert widget["accepts_legacy_embed"]
        assert widget["name"] == "Web chat · Widget 2" and widget["enabled"]
        assert widget["config"]["allowed_origins"] == ["https://example.org"]
        assert widget["instructions"] == "Prior" and widget["version_pin"] == 1
        assert self.channel_id("web") == web
        operation = self.operations + "/" + tool["name"]
        assert self.client.get(operation).json()["channels"] == [web, widget["id"]]
        self.provider.scripts["Submit open"] = [call(tool["model_name"], status="open")]
        chat = "/api/v1/public/widgets/" + widget["id"] + "/chat"
        answer = chat_result(self.client.post(chat, headers=self.headers, json={"question": "Submit open"}))
        suffix = "/actions/" + answer["review_id"]
        assert self.client.post(self.public_url() + "/chat" + suffix, headers=self.headers,
                                json={"action": "review"}).status_code == 404
        review = self.client.post(chat + suffix, headers=self.headers, json={"action": "review"}).json()
        self.client.patch(self.channel_url("widget"), json={"enabled": False}).raise_for_status()
        assert self.client.post(chat + suffix, headers=self.headers,
                                json=dict(action="confirm", approval=review["approval"])).status_code == 403
        assert not self.response.receipts
        with pytest.raises(RuntimeError, match="Independent"):
            migrate_to(self.engine, "pg_0008", downgrade=True)
        spec = specification("insert", channels=[web], public_review=True)
        self.client.put(operation, json=dict(revision=self.item["revision"], spec=spec)).raise_for_status()
        assert self.client.get(operation).json()["channels"] == [web]

    def test_widget_requires_its_own_grant_and_anonymous_review(self):
        from supabase_fixture import specification
        from support import chat_result

        self.setup_builder()
        self.upload()
        widget = self.client.post(self.base + "/channels", json=dict(kind="widget", name="Store")).json()["id"]
        other = self.base_of(self.create_org("Other"))
        foreign = self.client.post(other + "/channels", json=dict(kind="widget", name="Store")).json()["id"]
        for channel, reviewed in ((widget, False), (foreign, True), (self.channel_id("api"), True)):
            spec = specification("insert", channels=[channel], public_review=reviewed)
            assert self.client.post(self.operations, json=dict(revision=self.item["revision"], spec=spec)).status_code == 422
        tool = self.enable("insert", channels=[self.channel_id("web")], public_review=True)
        choice = dict(connector_id=self.item["id"], name=tool["name"], review=tool["review"])
        self.client.post(self.base + "/versions", json=dict(name="A", tools=dict(operations=[choice]))).raise_for_status()
        self.client.patch(self.channel_url("widget"), json={"enabled": True}).raise_for_status()
        chat = "/api/v1/public/widgets/" + widget + "/chat"
        before = len(self.provider.requests)
        result = chat_result(self.client.post(chat, headers=self.headers, json={"question": "How long?"}))
        assert "review_id" not in result
        offered = [tool["function"]["name"] for _, body in self.provider.requests[before:] for tool in body.get("tools", [])]
        assert tool["model_name"] not in offered
        assert not self.response.receipts

    def test_hosted_grant_and_proof(self):
        from support import call, chat_result
        self.setup_builder()
        self.upload()
        channel = self.channel_id("web")
        tool = self.enable("insert", channels=[channel], public_review=True)
        selection = dict(connector_id=self.item["id"], name=tool["name"], review=tool["review"])
        published = self.client.post(self.base + "/versions", json=dict(name="A", tools=dict(operations=[selection])))
        assert published.status_code == 201, published.text
        assert self.client.post(self.base + "/versions", json=dict(name="B", from_version=1)).status_code == 409
        self.share()
        self.provider.scripts["Submit open"] = [call(tool["model_name"], status="open")]
        chat = self.public_url() + "/chat"
        answer = chat_result(self.client.post(chat, headers=self.headers, json={"question": "Submit open"}))
        path = chat + "/actions/" + answer["review_id"]
        for change in ({"x-askbase-review": "f" * 64}, {"origin": "https://wrong.invalid"}):
            assert self.client.post(path, headers={**self.headers, **change}, json={"action": "review"}).status_code == 404
        review = self.client.post(path, headers=self.headers, json={"action": "review"}).json()
        assert self.client.post(self.base + "/versions", json={"name": "C"}).status_code == 201
        denied = self.client.post(path, headers=self.headers, json=dict(action="confirm", approval=review["approval"]))
        assert denied.status_code in (403, 409)
        assert not self.response.receipts

    def test_reenter_missing_values_and_invalidate_old_review(self):
        from support import call, chat_result
        self.setup_builder()
        tool = self.enable("insert")
        self.provider.scripts["File"] = [call(tool["model_name"])]
        chat = self.base + "/chat"
        result = chat_result(self.client.post(chat, headers=self.headers, json={"question": "File"}))
        path = chat + "/actions/" + result["review_id"]

        def post(action, **fields):
            return self.client.post(path, headers=self.headers, json=dict(action=action, **fields))

        first = post("review").json()
        assert first["missing"]
        assert post("confirm", approval=first["approval"]).status_code == 422
        assert post("revise", approval=first["approval"], inputs={"tenant": "other"}).status_code == 422
        updated = post("revise", approval=first["approval"], inputs={"status": "open"}).json()
        assert updated["values"] == {"status": "open"} and not updated["missing"]
        assert post("confirm", approval=first["approval"]).status_code == 403
        assert post("confirm", approval=updated["approval"], inputs={"status": "closed"}).status_code == 422
        assert post("confirm", approval=updated["approval"]).json()["status"] == "completed"
        assert self.calls[-1]["values"] == {"status": "open"}

    def test_public_read_and_unsupported_clients(self):
        from support import call, final, chat_result
        self.setup_builder()
        self.upload()
        channel = self.channel_id("web")
        tool = self.enable("select", channels=[channel], public_review=True)
        selection = dict(connector_id=self.item["id"], name=tool["name"], review=tool["review"])
        self.client.post(self.base + "/versions", json=dict(name="Read", tools=dict(operations=[selection]))).raise_for_status()
        self.share()
        self.provider.scripts["Read"] = [call(tool["model_name"]), final("ABC [1]", [1])]
        result = chat_result(self.client.post(self.public_url() + "/chat", json={"question": "Read"}))
        assert result["answer"].startswith("ABC")
        assert self.calls[-1]["audience"] == "public"
        self.client.patch(self.root, json=dict(name=tool["name"], revision=self.item["revision"], enabled=False)).raise_for_status()
        chat_result(self.client.post(self.public_url() + "/chat", json={"question": "Read"}))
        assert sum(c["op"] == "execute" for c in self.calls) == 2
        self.client.put(self.operations + "/" + tool["name"] + "/access",
                        json=dict(revision=self.item["revision"], suspended=True)).raise_for_status()
        self.client.post(self.public_url() + "/chat", json={"question": "Read"})
        assert sum(c["op"] == "execute" for c in self.calls) == 2

    def test_member_management_denied(self):
        with patch.object(self.services.members, "role_in", return_value="member"):
            assert self.client.post(self.path, json=BODY).status_code == 403
            assert self.client.post(self.path + "/test", json=BODY).status_code == 403
            assert self.client.get(self.base + "/tools").status_code == 403
        assert not self.calls

    def test_non_browser_clients_cannot_bind_even_with_proof(self):
        from types import SimpleNamespace
        from app.tools.supabase_runtime import bind

        self.setup_builder()
        self.upload()
        tool = self.enable("select", channels=[self.channel_id("web")], public_review=True)
        selection = dict(connector_id=self.item["id"], name=tool["name"], review=tool["review"])
        self.client.post(self.base + "/versions", json=dict(name="Public", tools=dict(operations=[selection]))).raise_for_status()
        self.share()
        key = self.client.post(self.channel_url("api") + "/keys", json={"name": "Test"}).json()["key"]
        auth = {**self.headers, "Authorization": "Bearer " + key}
        calls = len(self.calls)
        for path, body in [("/api/v1/responses", {"question": "Hello"}),
                           ("/v1/chat/completions", dict(model="askbase", messages=[dict(role="user", content="Hello")]))]:
            start = len(self.provider.requests)
            self.client.post(path, headers=auth, json=body).raise_for_status()
            chats = [b for p, b in self.provider.requests[start:] if p.endswith("/chat/completions")]
            assert chats and all(tool["model_name"] not in str(b.get("tools")) for b in chats)
        for channel, evaluation, browser in [("slack", False, True), ("gmail", False, True),
                                              ("api", False, True), (None, True, True), (None, False, False)]:
            turn = SimpleNamespace(evaluation=evaluation, channel=channel, events=SimpleNamespace(browser=browser))
            assert list(bind(turn, self.services.tools, {}, None, "")) == []
        assert len(self.calls) == calls

    def test_offline_or_invalid_catalog_never_removes_tools(self):
        self.setup_builder()
        self.enable("select")
        path = self.root + "/objects"
        first = self.client.get(path).json()
        original = self.response
        self.response = lambda data: dict(objects=[], total=1, revision="b" * 64)
        page = self.client.get(path + "?force=true").json()
        assert page["offline"] and page["objects"] == first["objects"]
        assert self.gateway.records.get(self.org_id, self.item["id"]).enabled
        self.response = original
        assert not self.client.get(path).json()["offline"]

    def test_explicit_downgrade_blocks_review_and_untrusted_results(self):
        from supabase_fixture import specification

        self.setup_builder()
        tool = self.enable("insert")
        path = self.propose(tool)
        review = self.client.post(path, headers=self.headers, json={"action": "review"}).json()
        with patch.object(self.services.members, "role_in", return_value="member"):
            result = self.client.post(path, headers=self.headers, json=dict(action="confirm", approval=review["approval"]))
            assert result.status_code == 403
        assert not self.response.receipts
        for row in ({"reference": "ok", "hidden": "private"}, {"reference": "private\u202e"},
                    {"reference": TOKEN}, {"reference": "x" * 8100}):
            self.response = lambda data: dict(status="completed", more=False, rows=[row])
            result = self.client.post(self.operations + "/preview", json=dict(
                revision=self.item["revision"], spec=specification()))
            assert result.status_code >= 400 and TOKEN not in result.text and "private" not in result.text

    def test_stale_response_and_admin_only_update(self):
        from supabase_fixture import specification
        self.setup_builder()
        update = specification("update")
        for mapping in [[], [dict(name="reference", op="eq", parameter="reference", required=False)]]:
            spec = dict(update, mappings=[update["mappings"][0], *mapping])
            assert self.client.post(self.operations, json=dict(revision=self.item["revision"], spec=spec)).status_code == 422
        old = self.gateway.item(self.org_id, self.item["id"])
        self.client.put(self.root + "/credentials", json={"token": TOKEN}).raise_for_status()
        from app.core.errors import ServiceError
        with self.assertRaises(ServiceError):
            self.gateway.records.store_page(self.org_id, old, {"objects": []}, set())
        assert self.gateway.records.cached(self.org_id, self.item["id"]) is None


    def test_other_session_and_organization_cannot_obtain_a_review_or_receipt(self):
        from fastapi.testclient import TestClient
        from support import OWNER_EMAIL, PASSWORD
        from app.application import create_app

        self.setup_builder()
        path = self.propose(self.enable("insert"))
        foreign = path.replace(self.base, self.base_of(self.create_org("Other")))
        with TestClient(create_app(self.settings)) as second:
            second.post("/api/v1/auth/login", json=dict(email=OWNER_EMAIL, password=PASSWORD)).raise_for_status()

            def denied(action):
                for client, endpoint in [(self.client, foreign), (second, path)]:
                    result = client.post(endpoint, headers=self.headers, json=dict(action=action))
                    assert result.status_code == 404 and "open" not in result.text and "ABC" not in result.text

            denied("review")
            approval = self.client.post(path, headers=self.headers, json={"action": "review"}).json()["approval"]
            self.client.post(path, headers=self.headers, json=dict(action="confirm", approval=approval)).raise_for_status()
            denied("status")
            assert len(self.response.receipts) == 1

    def test_disabled_or_replaced_authority_cannot_confirm(self):
        self.setup_builder()
        tool = self.enable("insert")
        for mode in ("rotation", "suspend", "disconnect"):
            path = self.propose(tool)
            approval = self.client.post(path, headers=self.headers, json={"action": "review"}).json()["approval"]
            if mode == "rotation":
                self.client.put(self.root + "/credentials", json={"token": TOKEN}).raise_for_status()
            elif mode == "suspend":
                for suspended in [True, False]:
                    item = self.gateway.item(self.org_id, self.item["id"])
                    self.client.put(self.root + "/access", json=dict(revision=item.revision, suspended=suspended)).raise_for_status()
            else:
                self.client.delete(self.root).raise_for_status()
            result = self.client.post(path, headers=self.headers, json=dict(action="confirm", approval=approval))
            assert result.status_code in (403, 404, 409)
        assert not self.response.receipts and all(c["op"] != "execute" for c in self.calls)

    def test_interrupted_claim_expires_without_worker_dispatch(self):
        self.setup_builder()
        path = self.propose(self.enable("insert"))
        approval = self.client.post(path, headers=self.headers, json={"action": "review"}).json()["approval"]
        records = self.services.tools.actions.records
        with self.database() as db:
            identifier, encrypted = db.execute("select id, encrypted from supabase_actions where org_id=%s",
                                               (self.org_id,)).fetchone()
            assert "open" not in encrypted
        records.pending(self.org_id, identifier, expected=encrypted, confirm=approval)
        with patch("app.repositories.supabase_repository.time", return_value=time() + 310):
            records.expire(self.org_id)
        result = self.client.post(path, headers=self.headers, json={"action": "status"})
        assert result.json()["status"] == "unknown"
        assert self.calls[-1]["op"] == "receipt" and all(c["op"] != "execute" for c in self.calls)
        with patch("app.repositories.supabase_repository.time", return_value=time() + 90000):
            records.expire(self.org_id)
        assert self.client.post(path, headers=self.headers, json={"action": "status"}).status_code == 404

    def test_reject_unexpected_redirect_rate_limit_and_oversized_body(self):
        self.setup_builder()
        for status, body in [(302, b"redirect"), (429, b"private"), (200, b"x" * 524289)]:
            def respond(request):
                return httpx.Response(status, content=body, headers={"location": "https://other.invalid/"})

            with patch("app.tools.outbound.httpx.AsyncHTTPTransport", return_value=httpx.MockTransport(respond)):
                response = self.client.get(self.root + "/objects?force=true")
                assert response.status_code == (429 if status == 429 else 502)
                assert TOKEN not in response.text and "private" not in response.text


def test_scalar_boundaries():
    from types import SimpleNamespace
    from app.tools.supabase_mapping import scalar

    for kind, good, bad in [
        ("date", "2024-02-29", "2026-02-29"),
        ("timestamp", "2026-01-01T08:30:00+05:00", "2026-01-01T08:30:00"),
        ("decimal", "0.000000000000000001", 0.1),
        ("integer", 0, 2**53),
        ("number", 0.5, float("inf")),
        ("text", "سلام", "x" * 501),
        ("boolean", False, 1),
    ]:
        col = SimpleNamespace(type=kind, nullable=True)
        assert scalar(col, good) and not scalar(col, bad)
        assert not scalar(col, None) and scalar(col, None, output=True)
