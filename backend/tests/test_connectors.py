import json
import logging
from unittest.mock import patch

import httpx
from api_fixture import KEY, TOKEN, FakeApi
from app.services.rag_service import CHANGE_UNCONFIRMED
from support import AppTestCase, call, chat_frames, chat_result, final
from tool_adapters import day_tool


def mcp_response(request: httpx.Request, description: str) -> httpx.Response:
    data = json.loads(request.content)
    if "id" not in data:
        return httpx.Response(202)
    tool = {
        "name": "lookup",
        "description": description,
        "annotations": {"readOnlyHint": True},
        "inputSchema": {
            "type": "object",
            "properties": {"number": {"type": "integer"}},
            "required": ["number"],
        },
    }
    results = {
        "initialize": {
            "protocolVersion": "2025-11-25",
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "test", "version": "1"},
        },
        "tools/list": {"tools": [tool, {**tool, "name": "write", "annotations": {}}]},
        "tools/call": {"content": [{"type": "text", "text": "Open"}]},
    }
    return httpx.Response(200, json={"jsonrpc": "2.0", "id": data["id"], "result": results[data["method"]]})


class ConnectorCase(AppTestCase):
    def setUp(self):
        super().setUp()
        self.path = self.base + "/tools"
        self.sent = []
        self.description = "Read the current order status."
        self.api = FakeApi()
        self.enterContext(patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]))
        self.enterContext(
            patch(
                "app.tools.outbound.httpx.AsyncHTTPTransport",
                side_effect=lambda **_: httpx.MockTransport(self.respond),
            )
        )

    def respond(self, request):
        self.sent.append(request)
        if request.url.path.endswith("/mcp") and request.method != "GET":
            return mcp_response(request, self.description)
        return self.api(request)

    def connect(self, name="Orders", **changes):
        data = {
            "kind": "mcp",
            "name": name,
            "url": f"https://{name.lower()}.example.org/mcp",
            "token": "test-credential",
            "shared": True,
        }
        data.update(changes)
        if data["kind"] == "api":
            del data["token"]  # A Custom API authenticates with secret headers only.
        result = self.client.post(self.path + "/connectors", json=data)
        assert result.status_code == 201, result.text
        assert "test-credential" not in result.text
        return result.json()

    def toggle(self, item, enabled=True, path=None):
        return self.client.patch(
            (path or self.path) + "/connectors/" + item["id"],
            json={"name": item["tools"][0]["name"], "revision": item["revision"], "enabled": enabled},
        )


class ConnectorTests(ConnectorCase):
    def test_mcp_isolated_review_and_drift(self):
        first, second = self.connect()["connector"], self.connect("Returns")["connector"]
        other = self.base_of(self.create_org("Other")) + "/tools"
        assert self.client.get(other).json()["connectors"] == []
        assert self.toggle(first, path=other).status_code == 404
        assert self.client.delete(other + "/connectors/" + first["id"]).status_code == 404
        names = []
        for item in (first, second):
            (tool,) = item["tools"]
            assert tool["name"] == "lookup" and not tool["enabled"]
            names.append(tool["model_name"])
            assert self.toggle(item).status_code == 204
        assert names[0] != names[1]
        for name in names:
            self.provider.scripts[name + " 12"] = [call(name, number=12), final("Open [1]", [1])]
            answer = chat_result(self.client.post(self.base + "/chat", json={"question": name + " 12"}))
            assert answer["citations"][0]["text"] == "Open"
        assert all(r.headers["Authorization"] == "Bearer test-credential" for r in self.sent)
        assert "test-credential" not in str(self.provider.requests)
        assert [r.headers["host"] for r in self.sent if b"tools/call" in r.content] == [
            "orders.example.org",
            "returns.example.org",
        ]
        with self.database() as db:
            counts = dict(db.execute("""
                select operation, count(*) from usage_attempts
                where org_id=%s and provider='mcp' group by operation
            """, (self.org_id,)).fetchall())
        assert counts["mcp_call"] == 2
        assert sum(counts.values()) == len(self.sent)
        self.description = "Changed operation"
        result = self.client.post(self.base + "/chat", json={"question": names[0] + " 12"})
        assert chat_frames(result)[-1]["type"] == "run.failed"
        assert len([r for r in self.sent if b"tools/call" in r.content]) == 2
        url = self.path + "/connectors/" + second["id"]
        assert self.client.post(url + "/refresh").status_code == 204
        assert self.toggle(second).status_code == 409
        assert all(not c["tools"][0]["enabled"] for c in self.client.get(self.path).json()["connectors"])
        assert self.client.delete(url).status_code == 204

    def test_admin_switches_do_not_lose_concurrent_changes(self):
        self.enterContext(day_tool())
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        from support import PASSWORD

        account = {"email": "admin@example.org", "password": PASSWORD}
        user = self.client.post(self.base + "/members", json=account).json()["user_id"]
        assert self.client.patch(self.base + "/members/" + user, json={"role": "admin"}).status_code == 204
        assert self.client.post("/api/v1/auth/login", json=account).status_code == 200
        barrier = Barrier(2)

        def toggle(name: str, enabled: bool) -> int:
            barrier.wait(timeout=5)
            return self.client.patch(self.path + "/switch", json={"name": name, "enabled": enabled}).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(toggle, "knowledge", False)
            second = pool.submit(toggle, "test.days", True)
            assert first.result(timeout=10) == second.result(timeout=10) == 204
        catalog = self.client.get(self.path).json()
        assert not catalog["knowledge_enabled"]
        assert next(op["enabled"] for op in catalog["python_tools"] if op["name"] == "test.days")
        assert not self.sent and not self.provider.requests

    def test_changed_operation_requires_review_of_the_latest_definition(self):
        original = self.connect()["connector"]
        assert self.toggle(original).status_code == 204
        url = self.path + "/connectors/" + original["id"]
        body = dict(name="lookup", revision=original["revision"], text="Use the order number.")
        assert self.client.put(url + "/instructions", json=body).status_code == 204
        saved = self.client.get(self.path).json()["connectors"][0]
        assert saved["revision"] == original["revision"] and saved["tools"][0]["instructions"] == body["text"]
        self.description = "Read the updated shipment status."
        for _ in range(2):
            assert self.client.post(url + "/refresh").status_code == 204
        before = len(self.sent)
        item, = self.client.get(self.path).json()["connectors"]
        tool, = item["tools"]
        assert tool["changed"] and not tool["enabled"] and not tool["instructions"]
        assert self.toggle(item).status_code == 409
        review = {"name": "lookup", "enabled": True, "reviewed": True}
        assert self.client.patch(url, json={**review, "revision": original["revision"]}).status_code == 409
        assert not self.client.get(self.path).json()["connectors"][0]["tools"][0]["enabled"]
        assert self.client.patch(url, json={**review, "revision": item["revision"]}).status_code == 204
        approved = self.client.get(self.path).json()["connectors"][0]["tools"][0]
        assert approved["enabled"] and not approved["changed"]
        assert len(self.sent) == before
        assert not self.provider.requests

    def test_refresh_cannot_restore_an_assignment_or_a_removed_connection(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event

        item = self.connect()["connector"]
        path = self.path + "/connectors/" + item["id"]
        assert self.toggle(item).status_code == 204
        entered, resume = Event(), Event()
        original = self.respond

        def pause(request):
            if b"tools/list" in request.content:
                entered.set()
                assert resume.wait(5)
            return original(request)

        with patch.object(self, "respond", pause), ThreadPoolExecutor(max_workers=1) as executor:
            for remove in (False, True):
                entered.clear()
                resume.clear()
                pending = executor.submit(self.client.post, path + "/refresh")
                assert entered.wait(5)
                try:
                    if remove:
                        assert self.client.delete(path).status_code == 204
                    else:
                        assert self.toggle(item, False).status_code == 204
                finally:
                    resume.set()
                assert pending.result(timeout=10).status_code == (404 if remove else 204)
                saved = self.client.get(self.path).json()["connectors"]
                assert saved == ([] if remove else [item])

    def test_api_uses_only_supplied_strings_and_respects_the_shared_remote_budget(self):
        item = self.connect(
            kind="api",
            description="Check order status",
            parameters={"code": "string"},
            query=["code"],
            fields=["status"],
            sample={"code": "A"},
        )["connector"]
        assert self.toggle(item).status_code == 204
        name = item["tools"][0]["model_name"]
        self.provider.scripts["Order A"] = [
            call(name, code="private-data"),
            final("No data", [], "insufficient_information"),
        ]
        chat_result(self.client.post(self.base + "/chat", json={"question": "Order A"}))
        assert len(self.sent) == 1
        batch = call(name, code="A")
        batch["tool_calls"] = [call(name, value, code=value)["tool_calls"][0] for value in "ABC"]
        self.provider.scripts["Orders A B C"] = [batch]
        answer = chat_result(self.client.post(self.base + "/chat", json={"question": "Orders A B C"}))
        assert answer["status"] == "no_answer" and len(self.sent) == 1

    def test_custom_api_filters_preview_and_evidence(self):
        result = self.connect(
            kind="api",
            description="Get order status",
            parameters={"number": "integer"},
            query=["number"],
            sample={"number": 42},
            fields=["status"],
        )
        assert result["preview"] == {"status": "Open"}
        item = result["connector"]
        assert self.toggle(item).status_code == 204
        name = item["tools"][0]["model_name"]
        self.provider.scripts["Order 42"] = [call(name, number=42), final("Open [1]", [1])]
        result = self.client.post(self.base + "/chat", json={"question": "Order 42"})
        assert "Open" in chat_result(result)["citations"][0]["text"]
        assert "excluded" not in result.text + str(self.provider.requests)
        assert self.sent[-1].url.params["number"] == "42"
        assert self.toggle(item, False).status_code == 204
        self.client.post(self.base + "/chat", json={"question": "Order 42"})
        assert name not in str(self.provider.requests[-1][1]["tools"])
        assert len(self.sent) == 2

    def test_local_switches_persist_and_do_not_change_other_tenants_or_evaluations(self):
        self.enterContext(day_tool())
        from app.core.target import Target
        from app.tools.registry import ToolRegistry
        from app.tools.runtime import Turn

        other = self.base_of(self.create_org("Independent")) + "/tools"
        assert self.client.get(self.path).json()["python_tools"][0]["enabled"] is False

        def switch(name, enabled):
            return self.client.patch(self.path + "/switch", json={"name": name, "enabled": enabled}).status_code

        assert switch("unknown", True) == 404
        assert switch("knowledge", False) == 204
        assert switch("test.days", True) == 204
        assert self.client.get(other).json()["knowledge_enabled"]
        assert not self.client.get(other).json()["python_tools"][0]["enabled"]
        self.provider.scripts["Days?"] = [
            call("day_count", start="2024-02-28", end="2024-03-01"),
            final("Two days [1]", [1]),
        ]
        answer = chat_result(self.client.post(self.base + "/chat", json={"question": "Days?"}))
        assert "2 calendar days" in answer["citations"][0]["text"]
        assert "retrieve_knowledge" not in str(self.provider.requests[-1][1])
        assert switch("test.days", False) == 204
        chat_result(self.client.post(self.base + "/chat", json={"question": "Hi"}))
        assert not self.provider.requests[-1][1].get("tools")
        rag = self.services.rag
        target = Target.draft()
        turn = Turn(
            self.org_id,
            target,
            rag.versions.pipeline(self.org_id, target),
            None,
            None,
            rag.retrieval,
            evaluation=True,
        )
        assert list(ToolRegistry(turn, rag.tools, "").operations) == ["retrieve_knowledge"]

    def test_production_registers_no_python_tools_and_ignores_a_stored_switch_for_a_removed_one(self):
        from app.core.target import Target
        from app.tools.registry import ToolRegistry
        from app.tools.runtime import Turn

        self.services.rag.tools.repository.switch(self.org_id, "dates.difference", True)
        assert self.client.get(self.path).json()["python_tools"] == []
        target = Target.draft()
        rag = self.services.rag
        turn = Turn(self.org_id, target, rag.versions.pipeline(self.org_id, target), None, None,
                    rag.retrieval, user_id=self.client.get("/api/v1/auth/me").json()["id"])
        assert list(ToolRegistry(turn, rag.tools, "").operations) == ["retrieve_knowledge"]
        chat_result(self.client.post(self.base + "/chat", json={"question": "Hi"}))
        request = self.provider.requests[-1][1]
        assert {tool["function"]["name"] for tool in request["tools"]} == {"retrieve_knowledge"}
        assert "dates.difference" not in str(request)

    def test_revocation_blocks_dispatch_and_members_cannot_manage(self):
        from app.core.errors import ServiceError
        from app.core.target import Target
        from app.tools.registry import ToolRegistry
        from app.tools.runtime import Turn
        from support import PASSWORD

        item = self.connect()["connector"]
        assert self.toggle(item).status_code == 204
        user_id = self.client.get("/api/v1/auth/me").json()["id"]
        rag = self.services.rag
        target = Target.draft()
        turn = Turn(
            self.org_id,
            target,
            rag.versions.pipeline(self.org_id, target),
            None,
            None,
            rag.retrieval,
            user_id=user_id,
        )
        bound = ToolRegistry(turn, rag.tools, "")
        assert self.toggle(item, False).status_code == 204
        with self.assertRaises(ServiceError):
            bound.prepare([{"name": item["tools"][0]["model_name"], "args": {"number": 2}}])
        assert not any(b"tools/call" in r.content for r in self.sent)
        account = {"email": "member@example.org", "password": PASSWORD}
        assert self.client.post(self.base + "/members", json=account).status_code == 201
        assert self.client.post("/api/v1/auth/login", json=account).status_code == 200
        assert self.toggle(item).status_code == 403
        assert self.client.delete(self.path + "/connectors/" + item["id"]).status_code == 403
        assert self.client.patch(self.path + "/switch", json={"name": "web", "enabled": False}).status_code == 403

    def test_destination_and_body_limits_no_plaintext_or_failed_saves(self):
        from app.services.website_crawler import public_addresses

        path = self.path + "/connectors"
        body = {
            "kind": "api",
            "name": "Lookup",
            "description": "Look up status",
            "url": "https://orders.example.org/",
            "fields": ["status"],
            "parameters": {},
            "sample": {},
            "shared": True,
            "headers": {"X-Api-Key": "test-credential"},
        }
        for change in (
            {"url": "http://example.org"},
            {"url": "https://example.org/?token=test-credential"},
            {"shared": False},
            {"description": "    "},
            {"fields": []},
            {"parameters": {"id": "integer"}, "query": ["id"], "sample": {"id": "a"}},
        ):
            result = self.client.post(path, json={**body, **change})
            assert result.status_code == 422 and "test-credential" not in result.text
        with patch("app.tools.outbound.public_addresses", public_addresses):
            assert self.client.post(path, json={**body, "url": "https://127.0.0.1/"}).status_code == 422
        assert not self.sent
        for response in (
            httpx.Response(302, headers={"location": "https://other.example.org/"}),
            httpx.Response(200, json={"status": 1, "private": "x" * 550000}),
            httpx.Response(200, json={"status": "test-credential"}),
        ):
            with patch.object(self, "respond", return_value=response):
                result = self.client.post(path, json=body)
                assert result.status_code == 502 and "test-credential" not in result.text
        assert not self.client.get(self.path).json()["connectors"]

    def test_connection_list_constant_sql_cost_and_encrypted_storage(self):
        from sqlalchemy import event

        counts = []

        def count(*_):
            counts[-1] += 1

        self.connect()
        for _ in range(2):
            sent = len(self.sent)
            counts.append(0)
            event.listen(self.services.engine, "before_cursor_execute", count)
            try:
                result = self.client.get(self.path)
                assert result.status_code == 200 and "test-credential" not in result.text
                assert len(self.sent) == sent and not self.provider.requests
            finally:
                event.remove(self.services.engine, "before_cursor_execute", count)
            if len(counts) == 1:
                for i in range(7):
                    self.connect("Server" + str(i))
        assert 0 < counts[0] == counts[1]
        assert len(result.json()["connectors"]) == 8
        assert self.client.post(self.path + "/connectors", json={
            "name": "Ninth", "kind": "mcp", "url": "https://ninth.example.org/mcp", "shared": True,
        }).status_code == 409
        with self.database() as db:
            rows = db.execute(
                "select encrypted_token from draft_connectors where org_id=%s", (self.org_id,)
            ).fetchall()
            assert len(rows) == 8 and "test-credential" not in str(rows)


class WriteOperationTests(ConnectorCase):
    """A Custom API operation that changes data: never sent while connecting, sent once when asked, secrets write-only."""

    question = "Add the note Gate code 1234 to order 42"

    def connect_note(self, **changes):
        data = {
            "kind": "api", "name": "Notes", "url": "https://notes.example.org/orders/{number}/notes", "method": "POST",
            "shared": True, "description": "Add a note to an order", "fields": ["status"],
            "parameters": {"number": "integer", "title": "string"}, "body": ["title"],
            "headers": {"X-Api-Key": KEY, "Authorization": "Bearer " + TOKEN},
        }
        return self.client.post(self.path + "/connectors", json={**data, **changes})

    def note(self, item):
        name = item["tools"][0]["model_name"]
        self.provider.scripts[self.question] = [call(name, number=42, title="Gate code 1234"), final("Added [1]", [1])]
        return self.client.post(self.base + "/chat", json={"question": self.question})

    def stored_text(self):
        """Every row of every table in this test's schema, as text."""
        with self.database() as db:
            tables = db.execute(
                "select table_name from information_schema.tables where table_schema = current_schema()"
            ).fetchall()
            return "".join(
                str(db.execute(f'select row_to_json(t)::text from "{table}" t').fetchall()) for (table,) in tables
            )

    def test_a_write_is_not_sent_while_connecting_and_its_secrets_are_write_only(self):
        made = self.connect_note()
        assert made.status_code == 201, made.text
        assert made.json()["preview"] is None and self.api.requests == []
        item = made.json()["connector"]
        assert item["headers"] == ["Authorization", "X-Api-Key"]
        assert item["tools"][0]["method"] == "POST" and item["tools"][0]["enabled"] is False
        listed = self.client.get(self.path).text
        assert KEY not in made.text + listed and TOKEN not in made.text + listed
        assert KEY not in self.stored_text() and TOKEN not in self.stored_text()
        for change in ({"headers": {"Host": KEY}}, {"shared": False}, {"description": "Uses " + KEY}):
            refused = self.connect_note(name="Other", **change)
            assert refused.status_code in (422, 502) and KEY not in refused.text
        assert len(self.client.get(self.path).json()["connectors"]) == 1 and self.api.requests == []

    def test_a_post_is_sent_once_as_saved_and_no_secret_is_recorded_anywhere(self):
        item = self.connect_note().json()["connector"]
        assert self.toggle(item).status_code == 204
        records = []
        handler = logging.Handler(logging.DEBUG)
        handler.emit = lambda record: records.append(record.getMessage())
        root = logging.getLogger()
        root.addHandler(handler)
        try:
            self.api.default = httpx.Response(200, json={"status": "Added", "private": "excluded"})
            added = self.note(item)
            assert chat_result(added)["citations"][0]["text"] == '{"status": "Added"}'
            assert self.api.methods == ["POST"] and self.api.body() == {"title": "Gate code 1234"}
            assert self.api.where() == "https://notes.example.org/orders/42/notes"
            assert self.api.requests[0].headers["x-api-key"] == KEY
            self.api.default = httpx.Response(500, json={"error": KEY})
            failed = self.note(item)
            assert chat_result(failed)["answer"] == CHANGE_UNCONFIRMED, "a sent write never ends in a plain failure"
            assert self.api.methods == ["POST", "POST"], "a failing write is sent once and never retried"
        finally:
            root.removeHandler(handler)
        sessions = self.client.get(self.base + "/sessions").json()
        history = "".join(self.client.get(f"{self.base}/sessions/{s['id']}/messages").text for s in sessions)
        assert "Added" in history
        everywhere = added.text + failed.text + history + str(self.provider.requests) + self.stored_text() + "".join(records)
        assert KEY not in everywhere and TOKEN not in everywhere

    def test_rotation_after_binding_reloads_http_and_mcp_credentials(self):
        from app.tools import remote

        for item, replacement, expected in (
            (self.connect_note().json()["connector"], {"headers": {"Authorization": "Bearer rotated", "X-Api-Key": "updated"}}, "Bearer rotated"),
            (self.connect()["connector"], {"token": "rotated-mcp"}, "Bearer rotated-mcp"),
        ):
            assert self.toggle(item).status_code == 204
            original = remote.remote_operation

            def bind_then_rotate(turn, service, connector, choice, question):
                bound = original(turn, service, connector, choice, question)
                if connector.id == item["id"]:
                    url = self.path + "/connectors/" + item["id"] + "/credentials"
                    assert self.client.put(url, json=replacement).status_code == 204
                return bound

            self.sent.clear()
            with patch.object(remote, "remote_operation", bind_then_rotate):
                if item["kind"] == "api":
                    self.note(item)
                else:
                    name = item["tools"][0]["model_name"]
                    self.provider.scripts["Order 42"] = [call(name, number=42), final("Open [1]", [1])]
                    self.client.post(self.base + "/chat", json={"question": "Order 42"})
            assert self.sent
            assert all(request.headers.get("Authorization") == expected for request in self.sent)

    def test_another_organization_can_neither_change_nor_call_it(self):
        item = self.connect_note().json()["connector"]
        assert self.toggle(item).status_code == 204
        other = self.base_of(self.create_org("Other"))
        secrets = {"headers": {"X-Api-Key": "next-key", "Authorization": "Bearer next-token"}}
        credentials = "/tools/connectors/" + item["id"] + "/credentials"
        assert self.client.put(other + credentials, json=secrets).status_code == 404
        replaced = self.client.put(self.base + credentials, json=secrets)
        assert replaced.status_code == 204 and "next-key" not in replaced.text + self.stored_text()
        (same,) = self.client.get(self.path).json()["connectors"]
        assert (same["id"], same["revision"], same["tools"][0]["enabled"]) == (item["id"], item["revision"], True)
        self.note(item)
        assert self.api.requests.pop().headers["x-api-key"] == "next-key"
        assert self.client.get(other + "/tools").json()["connectors"] == []
        assert self.toggle(item, path=other + "/tools").status_code == 404
        assert self.client.delete(other + "/tools/connectors/" + item["id"]).status_code == 404
        name = item["tools"][0]["model_name"]
        self.provider.scripts[self.question] = [call(name, number=42, title="Gate code 1234"), final("Added [1]", [1])]
        refused = self.client.post(other + "/chat", json={"question": self.question})
        assert name not in str(self.provider.requests[-1][1].get("tools", [])) and self.api.requests == []
        assert chat_frames(refused)[-1]["type"] == "run.failed"


def test_sdk_streamable_http_interoperability():
    """Exercise the LangChain adapter against the official server inside an isolated ASGI transport."""
    import asyncio

    from app.tools.remote import discover, mcp_session
    from mcp.server.fastmcp import FastMCP
    from mcp.types import ToolAnnotations

    async def scenario():
        server = FastMCP("Fixture", stateless_http=True, json_response=True, host="fixture.example.org")

        @server.tool(annotations=ToolAnnotations(readOnlyHint=True))
        def square(value: int) -> int:
            """Square an integer."""
            return value * value

        app = server.streamable_http_app()
        async with server.session_manager.run():
            with (
                patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]),
                patch("app.tools.outbound.httpx.AsyncHTTPTransport", return_value=httpx.ASGITransport(app=app)),
            ):
                async with mcp_session("https://fixture.example.org/mcp", None, lambda: None) as session:
                    discovered = await discover(session, None)
                    assert list(discovered) == ["square"]
                    result = await session.call_tool("square", {"value": 3})
                    assert not result.isError and result.content[0].text == "9"

    asyncio.run(scenario())
