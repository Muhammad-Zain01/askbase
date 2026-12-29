"""Published answers and evaluations use their version's frozen tools."""
from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import patch

import httpx
from pydantic import ValidationError
from sqlalchemy import select

from app.core.errors import ServiceError
from app.models.usage import UsageAttempt
from app.schemas.version import ToolChoice
from app.services.agent_service import CHANGE_UNCONFIRMED
from app.services.tool_service import SCRAPERS
from app.tools.practice import ToolTest
from api_fixture import KEY, TOKEN, FakeApi
from support import call, chat_frames, chat_result, final
from test_version_snapshots import SnapshotCase
from version_names import DEFAULT_TOOLS

PAGE = "https://example.org/report"
ROWS = [{"url": PAGE, "title": "News", "description": "AI news"}]
# Context.dev answers a web search under `results` and a news search under `data`.
NEWS = {"results": ROWS, "data": ROWS, "creditsUsed": 1}


class ToolVersionCase(SnapshotCase):
    def setUp(self):
        super().setUp()
        self.tools_url = self.base + "/tools"
        self.sent = []
        self.enterContext(patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]))
        self.enterContext(patch("app.tools.outbound.httpx.AsyncHTTPTransport",
                                side_effect=lambda **_: httpx.MockTransport(self.respond)))

    def respond(self, request):
        self.sent.append(request)
        if request.method == "GET":
            return httpx.Response(200, json={"status": "Open"})
        return httpx.Response(201, json={"status": "Added"})

    def web_tools(self, org_id=None, limit=None, **assignments):
        base = self.base_of(org_id or self.org_id)
        path = base + "/settings/integrations/contextdev"
        with patch.object(SCRAPERS["contextdev"], "scrape"):
            assert self.client.post(path, json={"api_key": "test-only"}).status_code == 204
            assert self.client.post(path + "/test", json={"url": PAGE}).status_code == 204
        body = {"search_web": "contextdev", "search_news": "contextdev", **assignments}
        if limit:
            body["web_call_limit"] = limit
        assert self.client.patch(base + "/tools", json=body).status_code == 204

    def connector(self, name="Orders", org_id=None):
        base = self.base_of(org_id or self.org_id)
        made = self.client.post(base + "/tools/connectors", json={
            "kind": "api", "name": name, "url": f"https://{name.lower()}.example.org/orders", "shared": True,
            "description": "Read the current order status.", "parameters": {"number": "integer"},
            "query": ["number"], "sample": {"number": 1}, "fields": ["status"],
            "headers": {"X-Api-Key": "test-credential"}})
        assert made.status_code == 201, made.text
        item = made.json()["connector"]
        assert self.client.patch(f"{base}/tools/connectors/{item['id']}", json={
            "name": "lookup", "revision": item["revision"], "enabled": True}).status_code == 204
        return item

    def make(self, name, tools=None, **fields):
        response = self.create(name, **({"tools": tools} if tools is not None else {}), **fields)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def stored(self, number, org_id=None):
        with self.database() as db:
            return db.execute("select tools from versions where org_id = %s and number = %s",
                              (org_id or self.org_id, number)).fetchone()[0]

    def offered(self):
        return {tool["function"]["name"] for tool in self.provider.requests[-1][1].get("tools", [])}

    def search(self, response=None):
        payload = response or httpx.Response(200, request=httpx.Request("POST", "https://example.org"), json=NEWS)
        return patch("app.tools.scrapers.httpx.stream", return_value=nullcontext(payload))

    def sends(self, provider="contextdev"):
        with self.services.usage.repository.read() as db:
            return len(list(db.scalars(select(UsageAttempt).where(
                UsageAttempt.org_id == self.org_id, UsageAttempt.provider == provider,
                UsageAttempt.channel != "draft"))))


class FrozenWriteTests(ToolVersionCase):
    """A version freezes a write operation's request, headers by name, and refuses it once the connector differs."""

    question = "Add the note Gate code 1234 to order 42"

    def setUp(self):
        super().setUp()
        self.api = FakeApi(httpx.Response(200, json={"status": "Added"}))

    def respond(self, request):
        self.sent.append(request)
        return self.api(request)

    def test_a_frozen_post_keeps_header_names_only_and_is_refused_once_it_changes(self):
        self.upload()
        made = self.client.post(self.tools_url + "/connectors", json={
            "kind": "api", "name": "Notes", "url": "https://notes.example.org/orders/{number}/notes", "method": "POST",
            "shared": True, "description": "Add a note to an order", "fields": ["status"],
            "parameters": {"number": "integer", "title": "string"}, "body": ["title"],
            "headers": {"X-Api-Key": KEY, "Authorization": "Bearer " + TOKEN}})
        self.assertEqual(made.status_code, 201, made.text)
        item = made.json()["connector"]
        self.assertEqual(self.client.patch(f"{self.tools_url}/connectors/{item['id']}", json={
            "name": "request", "revision": item["revision"], "enabled": True}).status_code, 204)
        edit = dict(name="request", revision=item["revision"], text="Use for delivery notes.")
        endpoint = self.tools_url + "/connectors/" + item["id"] + "/instructions"
        assert self.client.put(endpoint, json={**edit, "text": KEY}).status_code == 502
        assert self.client.put(endpoint, json=edit).status_code == 204
        self.make("Writes", {"knowledge": True, "web": [], "operations": [{"connector_id": item["id"], "name": "request"}]})
        frozen = self.stored(1)["operations"][0]["definition"]
        self.assertEqual(frozen["request"]["headers"], ["Authorization", "X-Api-Key"])
        self.assertNotIn(KEY, str(self.stored(1)))
        self.assertNotIn(TOKEN, str(self.stored(1)))
        self.share(True)
        name = item["tools"][0]["model_name"]
        self.provider.scripts[self.question] = [call(name, number=42, title="Gate code 1234"), final("Added [1]", [1])]
        answered = self.web(question=self.question)
        self.assertEqual(chat_result(answered)["citations"][0]["text"], '{"status": "Added"}')
        declaration = next(t["function"] for t in self.provider.requests[-1][1]["tools"] if t["function"]["name"] == name)
        assert "Use for delivery notes." in declaration["description"]
        assert "only when the user asks" in declaration["description"]
        self.assertEqual(self.api.methods, ["POST"])
        from app.core.target import Target
        agent = self.services.agent
        target = Target.of_version(1)
        agent.evaluate(self.org_id, target, "How long?", agent.versions.pipeline(self.org_id, target), ToolTest())
        self.assertEqual(self.offered(), {"retrieve_knowledge", name})
        self.provider.scripts[self.question] = [call(name, number=42, title="Gate code 1234"), final("Added [1]", [1])] * 2
        agent.evaluate(self.org_id, target, self.question, agent.versions.pipeline(self.org_id, target), ToolTest())
        self.assertEqual(self.api.methods, ["POST"], "a test without settings cannot repeat the frozen write")
        self.api.default = httpx.Response(503)
        unknown = self.web(question=self.question)
        self.assertEqual(chat_result(unknown)["answer"], CHANGE_UNCONFIRMED)
        self.assertEqual(self.api.methods, ["POST", "POST"])
        with self.database() as db:
            saved = db.execute("select answer from visitor_exchanges where org_id = %s", (self.org_id,)).fetchall()
        self.assertIn((CHANGE_UNCONFIRMED,), saved, "the exchange is kept, so a push channel sends it too")
        with self.database() as db:
            db.execute("""update draft_connectors set definitions =
                jsonb_set(definitions::jsonb, '{request,request,method}', '"PUT"')::json where org_id = %s""", (self.org_id,))
        refused = self.web(question=self.question)
        self.assertEqual(chat_frames(refused)[-1]["type"], "run.failed")
        self.assertEqual(self.api.methods, ["POST", "POST"], "nothing is sent for a definition that is not the frozen one")
        self.assertNotIn(KEY, answered.text + refused.text)


class CallerTests(ToolVersionCase):
    """A published turn is identified by its channel. Losing that identity must never mean being allowed."""

    def web_version(self):
        self.upload()
        self.web_tools()
        self.make("Searching", {"knowledge": True, "web": ["search_news"], "operations": []})
        self.share(True)

    def test_a_turn_with_neither_a_member_nor_a_channel_is_refused_before_any_provider_request(self):
        from app.core.errors import ServiceError
        from app.core.target import Target
        from app.schemas.rag import ChatRequest
        from app.tools.runtime import Turn
        import asyncio

        self.web_version()
        agent = self.services.agent
        target = Target.of_version(1)
        turn = Turn(self.org_id, target, agent.versions.pipeline(self.org_id, target), 1, agent.retrieval)
        question = "Find AI news"
        self.provider.scripts[question] = [call("search_news", query="AI news"), final("Done [1]", [1])]
        before = len(self.provider.requests)
        with self.search() as send, self.assertRaises(ServiceError):
            asyncio.run(agent.run(ChatRequest(question=question), turn))
        self.assertEqual(len(self.provider.requests), before, "the model was never asked")
        send.assert_not_called()

    def test_a_channel_turned_off_mid_turn_refuses_the_next_tool_call(self):
        self.web_version()
        channel = self.channel_id("web")
        question = "Find AI news 1 and 2"
        self.provider.scripts[question] = [
            call("search_news", "a", query="AI news 1"), call("search_news", "b", query="AI news 2"), final("Done [1]", [1]),
        ]
        response = httpx.Response(200, request=httpx.Request("POST", "https://example.org"), json=NEWS)

        def first_send(*args, **kwargs):
            self.services.channels.channels.update(self.org_id, channel, {"enabled": False})
            return nullcontext(response)

        before = len(self.provider.requests)
        with patch("app.tools.scrapers.httpx.stream", side_effect=first_send) as send:
            result = self.web(question=question)
        self.assertEqual(send.call_count, 1, "the second call was refused before anything was sent")
        chats = [body for path, body in self.provider.requests[before:] if path.endswith("/chat/completions")]
        self.assertEqual(len(chats), 2, "the first result reached the model, which then asked for the second call")
        self.assertEqual(chat_frames(result)[-1]["type"], "run.failed")


class FrozenToolsTests(ToolVersionCase):
    def test_instructions_freeze_independently_of_review_and_draft(self):
        self.upload()
        self.web_tools()
        item = self.connector()
        remote = f"/tools/connectors/{item['id']}/instructions"
        body = dict(name="lookup", revision=item["revision"], text="Use order numbers.")
        other = self.base_of(self.create_org("Separate"))
        assert self.client.put(other + remote, json=body).status_code == 404
        assert self.client.put(self.base + remote, json={**body, "revision": "0"*32}).status_code == 409
        assert self.client.put(self.base + remote, json=body).status_code == 204
        for name in ("knowledge", "web.search_news", "web.scraper"):
            assert self.client.put(self.tools_url + "/instructions", json=dict(name=name, text="Choose " + name)).status_code == 204
        choice = dict(web=["search_news"], operations=[dict(name="lookup", connector_id=item["id"])])
        self.make("First", choice)
        first = self.stored(1)
        assert "web.scraper" not in str(first)
        assert self.client.put(self.base + remote, json={**body, "text": "Use new orders."}).status_code == 204
        assert self.client.put(self.tools_url + "/instructions", json=dict(name="knowledge", text="New draft.")).status_code == 204
        assert self.client.put(self.tools_url + "/instructions", json=dict(name="web.search_news", text="New search.")).status_code == 204
        self.make("Copy", choice, from_version=1)
        assert self.stored(2) == first == self.stored(1)
        self.share(True)
        self.web(question="Hi")
        descriptions = {t["function"]["name"]: t["function"]["description"] for t in self.provider.requests[-1][1]["tools"]}
        assert "Use order numbers." in descriptions[item["tools"][0]["model_name"]]
        assert "Choose knowledge" in descriptions["retrieve_knowledge"]
        assert "Choose web.search_news" in descriptions["search_news"]
        self.make("Next", choice)
        assert "Use new orders." in str(self.stored(3))
        self.make("Default")
        assert self.stored(4)["instructions"] == {"knowledge": "New draft."}

    def test_default_tools_are_knowledge_only_and_published_answers_do_not_change(self):
        self.upload()
        self.web_tools()
        self.connector()
        self.sent.clear()
        version = self.make("Plain")
        self.assertEqual(version["tools"], {"knowledge": True, "web": [], "web_call_limit": 3, "operations": []})
        self.assertEqual(self.stored(1), DEFAULT_TOOLS)
        self.share(True)
        self.provider.scripts["How long?"] = [call("retrieve_knowledge", query="returns"), final("30 days [1]", [1])]
        answer = self.ask()
        self.assertEqual(answer["status"], "answered")
        self.assertEqual(self.offered(), {"retrieve_knowledge"}, "web and Custom API tools are on in Tools, not in the version")
        self.assertEqual(self.sends(), 0)
        self.assertFalse(self.sent)

    def test_the_web_limit_is_frozen_and_the_ledger_counts_exactly_the_sends(self):
        self.upload()
        self.web_tools(limit=2)
        self.make("Searching", {"knowledge": True, "web": ["search_news"], "operations": []})
        self.assertEqual(self.stored(1)["web_call_limit"], 2)
        self.share(True)
        self.assertEqual(self.client.patch(self.tools_url, json={"web_call_limit": 4}).status_code, 204)
        self.assertEqual(self.stored(1)["web_call_limit"], 2, "the Tools page never changes a version")
        question = "Find AI news 1, 2 and 3"
        self.provider.scripts[question] = [
            call("search_news", "a", query="AI news 1"), call("search_news", "b", query="AI news 2"),
            call("search_news", "c", query="AI news 3"), final("Done [1]", [1]),
        ]
        before = len(self.provider.requests)
        with self.search() as send:
            response = self.web(question=question)
        result = chat_result(response)
        self.assertEqual(result["status"], "answered", "it answers from the two results it has")
        chats = [body for path, body in self.provider.requests[before:] if path.endswith("/chat/completions")]
        self.assertEqual(len(chats), 4)
        self.assertFalse(chats[-1].get("tools"), "no further call is offered")
        self.assertIn("Tool budget reached", chats[-1]["messages"][-1]["content"])
        self.assertEqual(send.call_count, 2)
        self.assertEqual(self.sends(), 2, "the ledger holds one attempt per actual send and none for the refusal")
        self.assertNotIn("test-only", response.text)

    def test_knowledge_off_makes_no_retrieval(self):
        self.upload()
        self.web_tools()
        self.make("Web only", {"knowledge": False, "web": ["search_web"], "operations": []})
        self.share(True)
        question = "What is new?"
        self.provider.scripts[question] = [call("search_web", query="what is new"), final("News [1]", [1])]
        indexed = len(self.provider.requests)
        with self.search():
            result = chat_result(self.web(question=question))
        self.assertEqual(self.offered(), {"search_web"})
        self.assertEqual([c["kind"] for c in result["citations"]], ["web"])
        self.assertFalse([p for p, _ in self.provider.requests[indexed:] if p.endswith("embeddings")])

    def test_a_missing_required_credential_excludes_the_frozen_operation(self):
        self.upload()
        item = self.connector()
        self.make("Orders", {"knowledge": True, "web": [], "operations": [{"connector_id": item["id"], "name": "lookup"}]})
        self.share(True)
        with self.database() as db:
            db.execute("update draft_connectors set encrypted_headers = null where org_id = %s and id = %s",
                       (self.org_id, item["id"]))
        self.provider.scripts["How long?"] = [call("retrieve_knowledge", query="returns"), final("30 days [1]", [1])]
        self.sent.clear()
        self.assertEqual(self.ask()["status"], "answered")
        self.assertEqual(self.offered(), {"retrieve_knowledge"})
        self.assertFalse(self.sent)

    def test_a_removed_connector_is_not_bound_and_the_turn_answers(self):
        self.upload()
        item = self.connector()
        self.make("Orders", {"knowledge": True, "web": [], "operations": [{"connector_id": item["id"], "name": "lookup"}]})
        self.share(True)
        self.provider.scripts["How long?"] = [call("retrieve_knowledge", query="returns"), final("30 days [1]", [1])]
        self.ask()
        self.assertIn(item["tools"][0]["model_name"], self.offered())
        self.assertEqual(self.client.delete(f"{self.tools_url}/connectors/{item['id']}").status_code, 204)
        self.assertEqual(self.ask()["status"], "answered")
        self.assertEqual(self.offered(), {"retrieve_knowledge"})
        self.assertEqual(self.stored(1)["operations"][0]["connector_id"], item["id"], "the version keeps what it froze")

    def test_a_changed_definition_is_refused_and_no_call_is_sent(self):
        self.upload()
        item = self.connector()
        self.make("Orders", {"knowledge": True, "web": [], "operations": [{"connector_id": item["id"], "name": "lookup"}]})
        self.share(True)
        name = item["tools"][0]["model_name"]
        question = f"{name} 12"
        self.provider.scripts[question] = [call(name, number=12), final("Open [1]", [1])]
        self.assertEqual(chat_result(self.web(question=question))["citations"][0]["text"], '{"status": "Open"}')
        calls = lambda: len(self.sent)
        before = calls()
        with self.database() as db:
            db.execute("""update draft_connectors set definitions = jsonb_set(definitions::jsonb, '{lookup,description}', '"A different operation"')
                          where org_id = %s and id = %s""", (self.org_id, item["id"]))
        refused = self.web(question=question)
        self.assertEqual(chat_frames(refused)[-1]["type"], "run.failed")
        self.assertEqual(calls(), before, "nothing is sent for a definition that is not the frozen one")
        self.assertNotIn("test-credential", refused.text)
        live = self.client.get(self.tools_url).json()["connectors"][0]
        self.assertFalse(live["tools"][0]["changed"], "a published turn leaves the Tools page as it is")

    def test_an_evaluation_has_the_tools_of_its_version(self):
        self.upload()
        self.web_tools()
        item = self.connector()
        self.make("Everything", {"knowledge": True, "web": ["search_web", "search_news"],
                                 "operations": [{"connector_id": item["id"], "name": "lookup"}]})
        for change in ({"search_web": None}, {"scraper": "contextdev"}):
            self.assertEqual(self.client.patch(self.tools_url, json=change).status_code, 204)
        agent = self.services.agent
        from app.core.target import Target
        self.sent.clear()
        settings = agent.versions.pipeline(self.org_id, Target.of_version(1))
        with self.search() as send:
            agent.evaluate(self.org_id, Target.of_version(1), "How long?", settings, ToolTest())
        self.assertEqual(self.offered(), {"retrieve_knowledge", "search_news", item["tools"][0]["model_name"]})
        send.assert_not_called()
        self.assertFalse(self.sent)

    def test_draft_switches_never_change_a_version_and_a_version_ignores_them(self):
        self.upload()
        self.web_tools()
        self.make("Searching", {"knowledge": True, "web": ["search_web"], "operations": []})
        before = self.stored(1)
        self.assertEqual(self.client.patch(f"{self.tools_url}/switch", json={"name": "knowledge", "enabled": False}).status_code, 204)
        self.assertEqual(self.stored(1), before)
        self.share(True)
        self.provider.scripts["How long?"] = [call("retrieve_knowledge", query="returns"), final("30 days [1]", [1])]
        self.ask()
        self.assertEqual(self.offered(), {"retrieve_knowledge", "search_web"})

    def test_a_rename_never_changes_the_tools(self):
        self.upload()
        self.make("First", {"knowledge": True, "web": [], "operations": []})
        before = self.row(1)
        for body in ({"tools": {"knowledge": False}}, {"web": ["search_web"]}, {"name": "X", "tools": {}}):
            self.assertEqual(self.client.patch(f"{self.versions_url}/1", json=body).status_code, 422, body)
        self.assertEqual(self.row(1), before)

    def change(self, number, tools, replaces=None, org_id=None):
        """Sends the change as the page does: with the tools the version is listed with."""
        if replaces is None:
            replaces = next(item for item in self.listing() if item["number"] == number)["tools"]
        replaces = {**replaces, "operations": [{"connector_id": item["connector_id"], "name": item["name"]}
                                              for item in replaces["operations"]]}
        url = f"{self.base_of(org_id or self.org_id)}/versions/{number}/tools"
        return self.client.put(url, json={"tools": tools, "replaces": replaces})

    def test_tools_are_added_and_removed_on_the_same_version_and_its_channel_uses_them_next(self):
        self.upload()
        self.web_tools()
        item = self.connector()
        self.make("One")
        self.share(True)
        before = self.row(1)[:-1]
        lookup = {"connector_id": item["id"], "name": "lookup"}
        changed = self.change(1, {"knowledge": True, "web": ["search_news"], "web_call_limit": 2, "operations": [lookup]})
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual((changed.json()["number"], changed.json()["in_use"]), (1, True))
        self.assertEqual(len(self.listing()), 1, "no new version is made")
        self.assertEqual(self.stored(1)["operations"][0]["definition"]["request"]["url"], "https://orders.example.org/orders")
        self.provider.scripts["How long?"] = [call("retrieve_knowledge", query="returns"), final("30 days [1]", [1])]
        self.ask()
        self.assertEqual(self.offered(), {"retrieve_knowledge", "search_news", item["tools"][0]["model_name"]})
        self.assertEqual(self.change(1, {"knowledge": True, "web": [], "operations": []}).status_code, 200)
        self.provider.scripts["How long?"] = [call("retrieve_knowledge", query="returns"), final("30 days [1]", [1])]
        self.ask()
        self.assertEqual(self.offered(), {"retrieve_knowledge"}, "a removed tool is gone from the next answer")
        self.assertEqual(self.row(1)[:-1], before, "settings, snapshot, name and note stay")

    def test_an_edit_keeps_every_other_tool_as_it_was(self):
        self.upload()
        self.web_tools()
        item = self.connector()
        lookup = {"connector_id": item["id"], "name": "lookup"}
        self.make("One", {"knowledge": True, "web": ["search_news"], "operations": [lookup]})
        frozen = self.stored(1)["operations"]
        self.assertEqual(self.client.delete(f"{self.tools_url}/connectors/{item['id']}").status_code, 204)
        self.assertEqual(self.client.patch(self.tools_url, json={"search_news": None}).status_code, 204)
        kept = {"knowledge": False, "web": ["search_news"], "operations": [lookup]}
        self.assertEqual(self.change(1, kept).status_code, 200)
        self.assertEqual((self.stored(1)["knowledge"], self.stored(1)["operations"]), (False, frozen))
        self.assertEqual(self.change(1, {"knowledge": False, "web": ["search_news"], "operations": []}).status_code, 200)
        self.assertEqual(self.change(1, kept).status_code, 404, "a removed operation needs its connection to come back")

    def test_an_old_page_cannot_bring_back_a_tool_that_was_removed(self):
        self.upload()
        item = self.connector()
        lookup = {"connector_id": item["id"], "name": "lookup"}
        seen = self.make("One", {"knowledge": True, "web": [], "operations": [lookup]})["tools"]
        self.assertEqual(self.change(1, {"knowledge": True, "web": [], "operations": []}).status_code, 200)
        before = self.stored(1)
        self.assertEqual(self.change(1, {"knowledge": False, "web": [], "operations": [lookup]}, seen).status_code, 409)
        self.assertEqual(self.stored(1), before)

    def test_only_an_admin_of_the_organization_can_change_a_versions_tools(self):
        self.upload()
        mine = self.connector()
        self.make("Mine")
        other = self.create_org("Globex")
        self.upload(org_id=other)
        self.assertEqual(self.create("Theirs", org_id=other).status_code, 201)
        plain = {"knowledge": True, "web": [], "web_call_limit": 3, "operations": []}
        stolen = {**plain, "operations": [{"connector_id": mine["id"], "name": "lookup"}]}
        self.assertEqual(self.change(1, stolen, plain, other).status_code, 404, "another organization's connection")
        self.assertEqual(self.change(2, plain, plain).status_code, 404)
        self.assertEqual(self.stored(1, other), DEFAULT_TOOLS)
        with self.database() as db:
            db.execute("update memberships set role = 'member' where org_id = %s", (self.org_id,))
        self.assertEqual(self.change(1, {**plain, "knowledge": False}, plain).status_code, 403)
        self.assertEqual(self.stored(1), DEFAULT_TOOLS)

    def test_a_choice_must_name_active_reviewed_tools(self):
        self.upload()
        item = self.connector()
        self.assertEqual(self.create("A", tools={"knowledge": True, "web": ["search_web"], "operations": []}).status_code, 409,
                         "no verified provider is assigned yet")
        self.assertEqual(self.create("B", tools={"knowledge": True, "web": [], "operations": [
            {"connector_id": item["id"], "name": "write"}]}).status_code, 409, "a write operation is not reviewed or on")
        for bad in ({"web": ["nope"]}, {"web": ["search_web", "search_web"]}, {"extra": 1},
                    {"operations": [{"connector_id": "x", "name": "lookup"}]}):
            self.assertEqual(self.create("C", tools=bad).status_code, 422, bad)
        self.assertEqual(self.listing(), [], "refused choices make no version and use no number")

    def test_save_as_new_version_starts_from_the_sources_tools(self):
        self.upload()
        self.web_tools()
        item = self.connector()
        first = self.make("One", {"knowledge": True, "web": ["search_news"],
                                  "operations": [{"connector_id": item["id"], "name": "lookup"}]})
        self.assertEqual(self.client.delete(f"{self.tools_url}/connectors/{item['id']}").status_code, 204)
        self.assertEqual(self.client.patch(self.tools_url, json={"search_news": None, "search_web": None}).status_code, 204)
        same = self.make("Two", None, from_version=1)
        self.assertEqual(same["tools"], first["tools"], "Save as new version keeps what the source froze")
        self.assertEqual(self.stored(2), self.stored(1))
        fewer = self.make("Three", {"knowledge": True, "web": [], "operations": []}, from_version=1)
        self.assertEqual((fewer["tools"]["web"], fewer["tools"]["operations"]), ([], []))
        self.assertEqual(self.create("Four", from_version=1, tools={"knowledge": True, "web": ["search_web"],
                                                                     "operations": []}).status_code, 409,
                         "a capability the source did not have must be active now")

    def test_two_organizations_never_share_tools_or_connectors(self):
        other = self.create_org("Globex")
        self.upload()
        self.upload(org_id=other)
        mine = self.connector()
        self.web_tools()
        self.assertEqual(self.create("Stolen", org_id=other, tools={"knowledge": True, "web": [], "operations": [
            {"connector_id": mine["id"], "name": "lookup"}]}).status_code, 404)
        self.assertEqual(self.create("Unverified", org_id=other,
                                     tools={"knowledge": True, "web": ["search_web"], "operations": []}).status_code, 409)
        self.make("Mine", {"knowledge": True, "web": ["search_web"],
                           "operations": [{"connector_id": mine["id"], "name": "lookup"}]})
        self.assertEqual(self.create("Theirs", org_id=other).status_code, 201)
        self.assertEqual(self.stored(1, other), DEFAULT_TOOLS)
        self.assertEqual([item["name"] for item in self.listing(other)], ["Theirs"])
        self.assertEqual(self.listing(other)[0]["tools"]["web"], [])


import pytest
from pydantic import BaseModel

from app.schemas.web import MAX_CALLS, VersionTools
from app.tools.policy import KNOWLEDGE_ONLY, ToolPolicy
from app.tools.runtime import Operation

OPERATION = {"connector_id": "a" * 32, "connector_name": "Orders", "kind": "api", "name": "lookup",
             "definition": {"description": "Read", "parameters": {"type": "object"}}}


@pytest.mark.parametrize("bad", [
    {"instructions": {"python.test": "Unpublished"}},
    {"instructions": {"web.scraper": "Inactive"}},
    {"knowledge": False, "instructions": {"knowledge": "Inactive"}},
    {"instructions": {"knowledge": "x" * 401}},
    {"web": ["nope"]}, {"web": ["search_web", "search_web"]}, {"web_call_limit": 0}, {"web_call_limit": MAX_CALLS + 1},
    {"web_call_limit": "3"}, {"knowledge": "yes"}, {"extra": 1}, {"operations": [{**OPERATION, "kind": "write"}]},
    {"operations": [OPERATION, OPERATION]}, {"operations": [{**OPERATION, "connector_id": "short"}]},
    {"operations": [{k: v for k, v in OPERATION.items() if k != "definition"}]},
])
def test_frozen_tools_are_validated_like_the_tools_page(bad):
    with pytest.raises(ValidationError):
        VersionTools.model_validate({"knowledge": True, "web": [], "web_call_limit": 3, "operations": [], **bad})


def test_a_frozen_policy_allows_exactly_what_the_version_chose():
    policy = ToolPolicy.frozen(VersionTools(web=["search_news"], web_call_limit=2, operations=[OPERATION]).model_dump())
    assert (policy.knowledge, policy.web_call_limit, policy.live) == (True, 2, False)
    assert [choice.operation_id for choice in policy.remote] == [f"api.{'a' * 32}.lookup"]

    def operation(kind, operation_id):
        return Operation(operation_id=operation_id, name="x", schema=BaseModel, label="x", provider="p", connection_id="c",
                         kind=kind, description="d", check_access=None, execute=None, identity=None)

    assert policy.allows(operation("indexed", "knowledge"))
    assert policy.allows(operation("web", "web.contextdev.search_news"))
    assert not policy.allows(operation("web", "web.contextdev.search_web"))
    assert policy.allows(operation("tool", f"api.{'a' * 32}.lookup"))
    assert not policy.allows(operation("tool", f"api.{'a' * 32}.write"))
    assert not policy.allows(operation("tool", "test.days")), "a version has no Python operations"
    assert not KNOWLEDGE_ONLY.allows(operation("web", "web.contextdev.search_news"))


def caller(**turn_fields):
    """`ToolService.check_caller` with a stand-in for its members and channels, and the turn's identity as given."""
    from types import SimpleNamespace
    from unittest.mock import MagicMock

    from app.services.tool_service import ToolService

    service = ToolService.__new__(ToolService)
    service.members, service.channels = MagicMock(), MagicMock()
    turn = SimpleNamespace(org_id="o", user_id=None, channel_id=None, evaluation=False, testing=None, **turn_fields)
    return service, turn


def test_check_caller_knows_a_member_a_channel_or_an_evaluation_and_nothing_else():
    from app.core.errors import ServiceError

    service, turn = caller()
    with pytest.raises(ServiceError):
        service.check_caller(turn)
    service.members.role_in.assert_not_called()
    service.channels.serving.assert_not_called()

    service, turn = caller()
    turn.user_id = "u"
    service.check_caller(turn)
    service.members.role_in.assert_called_once_with("o", "u")

    service, turn = caller()
    turn.channel_id = "c"
    service.channels.serving.return_value = True
    service.check_caller(turn)
    service.channels.serving.assert_called_once_with("o", "c")
    service.channels.serving.return_value = False
    with pytest.raises(ServiceError):
        service.check_caller(turn)

    service, turn = caller()
    turn.evaluation = True
    service.check_caller(turn)


def freezer(live_definition, *, enabled=True, changed=False, gone=False):
    from unittest.mock import MagicMock

    from app.services.version_tools import ToolFreezer

    item = SimpleNamespace(id=OPERATION["connector_id"], name="Orders", kind="api", instructions={},
                           definitions={} if gone else {"lookup": live_definition},
                           enabled=["lookup"] if enabled else [], changed=["lookup"] if changed else [])
    tools, connectors = MagicMock(), MagicMock()
    tools.policy.return_value = {"web_call_limit": 3}
    connectors.catalog.return_value = [] if gone else [item]
    connectors.get.return_value = item
    return ToolFreezer(tools, connectors)


def chosen(**changes):
    return ToolChoice.model_validate({"knowledge": True, "web": [], "operations": [
        {"connector_id": OPERATION["connector_id"], "name": "lookup"}], **changes})


SOURCE = {"knowledge": True, "web": [], "web_call_limit": 2, "operations": [{**OPERATION, "definition": {"v": 1}}]}


def test_saving_a_version_adopts_a_reviewed_change_to_a_chosen_operation():
    frozen = freezer({"v": 2}).freeze("o", chosen(), SOURCE)
    assert frozen["operations"][0]["definition"] == {"v": 2}


@pytest.mark.parametrize("state", [{"changed": True}, {"enabled": False}])
def test_a_changed_operation_is_adopted_only_once_it_is_reviewed_and_on(state):
    with pytest.raises(ServiceError) as raised:
        freezer({"v": 2}, **state).freeze("o", chosen(), SOURCE)
    assert raised.value.status_code == 409


def test_an_unchanged_or_removed_operation_and_a_save_without_a_choice_keep_the_copy():
    for tools in (freezer({"v": 1}, enabled=False), freezer({"v": 9}, gone=True)):
        assert tools.freeze("o", chosen(), SOURCE)["operations"][0]["definition"] == {"v": 1}
    assert freezer({"v": 2}).freeze("o", None, SOURCE)["operations"][0]["definition"] == {"v": 1}


@pytest.mark.parametrize("state", [{}, {"changed": True}, {"enabled": False}, {"gone": True}])
def test_editing_a_version_never_changes_an_operation_that_stays(state):
    assert freezer({"v": 2}, **state).change("o", chosen(web=[]), SOURCE)["operations"] == SOURCE["operations"]


def test_a_version_can_change_its_web_call_limit():
    assert freezer({"v": 1}).freeze("o", chosen(web_call_limit=4), SOURCE)["web_call_limit"] == 4
    assert freezer({"v": 1}).freeze("o", chosen(), SOURCE)["web_call_limit"] == 2
    assert freezer({"v": 1}).freeze("o", ToolChoice(web_call_limit=1))["web_call_limit"] == 1
    for bad in (0, 5, "2"):
        with pytest.raises(ValidationError):
            chosen(web_call_limit=bad)
