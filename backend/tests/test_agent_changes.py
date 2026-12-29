"""What an agent with a workspace key can change: only with the permission, always on record, and never by surprise."""
import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from multiprocessing import get_context
from threading import Event
from time import monotonic, sleep
from unittest.mock import patch

import httpx
import uvicorn
from sqlalchemy.exc import OperationalError

from app.agent_access.catalog import AgentTool, Catalog
from app.agent_access.change_tools import CHANGE_TOOLS, EVALUATIONS_A_DAY
from app.application import create_app
from app.schemas.agent_access import Input, Page
from app.schemas.keys import PERMISSIONS
from app.workers.worker import maintain
from test_agent_access import AgentCase
from test_version_tools import ToolVersionCase

NEW = {"knowledge.write", "assistant.write", "evaluations.run", "versions.publish", "channels.manage", "knowledge.delete"}
SECRET = "never-in-the-record"
# One change of each kind, sent to an organization made by `prepare`.
CHANGES = {
    "add_website": {"url": "https://docs.example.org/help"},
    "add_document": {"name": "delivery", "text": f"Delivery takes two days. {SECRET}"},
    "update_instructions": {"instructions": f"Answer in one sentence. {SECRET}"},
    "suggest_test_question": {"question": f"How long? {SECRET}", "good_answer": f"30 days. {SECRET}"},
    "run_evaluation": {},
    "publish_draft": {"name": "By an agent", "note": SECRET, "channel_ids": "{following}"},
    "update_channel": {"channel_id": "{web}", "instructions": f"Be brief. {SECRET}"},
    "remove_source": {"source_id": "{document}", "name": "policy.md"},
}
TARGETS = {
    "add_website": "https://docs.example.org/help", "add_document": "delivery.md", "update_instructions": "Draft",
    "suggest_test_question": "A test question", "run_evaluation": "draft", "publish_draft": "v2: By an agent",
    "update_channel": "Web chat: instructions", "remove_source": "policy.md",
}


class ChangeCase(ToolVersionCase, AgentCase):
    ask = AgentCase.ask  # Both cases have one.

    def setUp(self):
        self.jobs = self.enterContext(patch("app.composition.publish_evaluation"))
        super().setUp()

    def prepare(self, org_id=None):
        """Publishes one document, switches Web chat and the API on and approves one test question."""
        org_id = org_id or self.org_id
        self.go_live(org_id)
        document = self.client.get(f"{self.base_of(org_id)}/documents").json()[0]["id"]
        saved = self.client.post(f"{self.base_of(org_id)}/evaluations/questions", json={
            "question": "How long?", "good_answer": "30 days.", "status": "approved"})
        self.assertEqual(saved.status_code, 201, saved.text)
        return {"document": document, "following": self.following(org_id), "web": self.channel_id("web", org_id)}

    def following(self, org_id=None):
        return [item["id"] for item in self.channels_of(org_id) if item["enabled"] and item["version_pin"] is None]

    def channels_of(self, org_id=None):
        return self.client.get(f"{self.base_of(org_id or self.org_id)}/channels").json()

    @staticmethod
    def filled(name, place):
        return {key: place[value[1:-1]] if isinstance(value, str) and value.startswith("{") else value
                for key, value in CHANGES[name].items()}

    def record(self, key, org_id=None):
        response = self.client.get(f"{self.base_of(org_id or self.org_id)}/keys/{key['id']}/changes")
        self.assertEqual(response.status_code, 200, response.text)
        return [(item["tool"], item["target"], item["status"]) for item in response.json()]

    def state(self, org_id):
        """Everything a change tool could touch in one organization."""
        with self.database() as db:
            return {table: db.execute(f"select * from {table} where org_id = %s order by 1, 2", (org_id,)).fetchall()
                    for table in ("documents", "website_sources", "assistants", "evaluation_questions", "evaluation_runs", "versions",
                                  "channels", "key_actions")}


class PermissionTests(ChangeCase):
    def test_each_change_needs_its_own_permission_and_is_on_record_without_its_text(self):
        place = self.prepare()
        self.assertEqual({tool.name for tool in CHANGE_TOOLS}, set(CHANGES))
        self.assertEqual({tool.permission for tool in CHANGE_TOOLS}, NEW)
        for tool in CHANGE_TOOLS:
            with self.subTest(tool.name):
                without = self.agent_key(permissions=[name for name in PERMISSIONS if name != tool.permission])
                before = self.state(self.org_id)
                text = self.refused(without["key"], tool.name, **self.filled(tool.name, place))
                self.assertEqual(text, "This key cannot use a tool with that name.")
                self.assertEqual(self.state(self.org_id), before)
                key = self.agent_key(permissions=[tool.permission])
                started = datetime.now(timezone.utc).isoformat()
                self.read(key["key"], tool.name, **self.filled(tool.name, place))
                self.assertEqual(self.record(key), [(tool.name, TARGETS[tool.name], "done")])
                entry, = self.client.get(f"{self.base}/keys/{key['id']}/changes").json()
                self.assertTrue(started <= entry["created_at"] <= entry["finished_at"])
        with self.database() as db:
            self.assertNotIn(SECRET, str(db.execute("select * from key_actions").fetchall()))

    def test_a_key_from_before_these_permissions_still_only_reads(self):
        key = self.agent_key(permissions=[name for name in PERMISSIONS if name.endswith(".read")])["key"]
        listed = self.tools(key)
        self.assertEqual(len(listed), 11)
        self.assertTrue(all(tool.annotations.read_only_hint for tool in listed))
        self.assertFalse({tool.name for tool in listed} & set(CHANGES))

    def test_the_client_is_told_which_tools_change_or_take_away(self):
        hints = {tool.name: (tool.annotations.read_only_hint, tool.annotations.destructive_hint) for tool in self.tools(self.reader())}
        self.assertEqual({name for name, (reads, _) in hints.items() if not reads}, set(CHANGES))
        self.assertEqual({name for name, (_, takes) in hints.items() if takes}, {"publish_draft", "update_channel", "remove_source"})

    def test_a_change_tool_that_records_nothing_stops_askbase(self):
        for permission, target in (("knowledge.write", None), ("knowledge.read", lambda body: "x")):
            with self.assertRaisesRegex(RuntimeError, "must record its changes"):
                Catalog(None, None, [AgentTool("broken", permission, "", Input, lambda *_: Page(items=[]), target=target)])

    def test_no_change_reaches_another_organization(self):
        own, other = self.prepare(), self.create_org("Beta")
        foreign = self.prepare(other)
        key = self.agent_key(permissions=list(PERMISSIONS))
        before = self.state(other)
        for name, arguments in (
            ("publish_draft", self.filled("publish_draft", foreign)),
            ("update_channel", self.filled("update_channel", foreign)),
            ("update_channel", {"channel_id": foreign["web"], "enabled": False}),
            ("update_channel", {"channel_id": foreign["web"], "version": "latest"}),
            ("remove_source", self.filled("remove_source", foreign)),
        ):
            with self.subTest(name, arguments=arguments):
                self.refused(key["key"], name, **arguments)
        for name in ("add_website", "add_document", "update_instructions", "suggest_test_question", "run_evaluation"):
            self.read(key["key"], name, **self.filled(name, own))
        self.assertEqual(self.state(other), before)
        self.assertEqual({status for tool, _, status in self.record(key) if tool in ("remove_source", "update_channel")}, {"failed"})
        self.assertEqual(self.client.get(f"{self.base_of(other)}/keys/{key['id']}/changes").status_code, 404)


class RecordTests(ChangeCase):
    def test_without_a_record_there_is_no_change(self):
        key = self.agent_key(permissions=["assistant.write"])
        lost = OperationalError("insert", {}, Exception("private database text"))
        with patch.object(self.services.key_actions, "start", side_effect=lost):
            text = self.refused(key["key"], "update_instructions", instructions="Changed")
        self.assertEqual(text, "The change was not made, because it could not be recorded. Try again shortly.")
        self.assertEqual(self.client.get(self.assistant_url).json()["instructions"], "")
        with patch.object(self.services.key_actions, "finish", side_effect=lost):
            self.read(key["key"], "update_instructions", instructions="Changed")
        self.assertEqual(self.client.get(self.assistant_url).json()["instructions"], "Changed")
        self.assertEqual(self.record(key), [("update_instructions", "Draft", "started")])

    def test_a_change_that_fails_says_so_and_a_wrong_argument_is_no_change(self):
        key = self.agent_key(permissions=["channels.manage"])
        self.refused(key["key"], "update_channel", channel_id="nothing", enabled=True)
        self.refused(key["key"], "update_channel", channel_id=self.channel_id("web"), enabled=True)
        for wrong in ({}, {"enabled": True, "version": "latest"}, {"name": "Other"}, {"config": {}}, {"enabled": "yes"}):
            self.assertIn("Correct these arguments.", self.refused(key["key"], "update_channel", channel_id=self.channel_id("web"), **wrong))
        self.assertEqual([status for *_, status in self.record(key)], ["failed", "failed"])

    def test_a_password_or_token_in_an_address_is_not_recorded(self):
        key = self.agent_key(permissions=["knowledge.write"])
        self.refused(key["key"], "add_website", url="https://user:hidden-word@example.com/a?token=hidden-word#hidden-word")
        self.refused(key["key"], "add_website", url="hidden-word")
        self.assertEqual({target for _, target, _ in self.record(key)}, {"https://example.com/a", "A website"})
        self.assertNotIn("hidden-word", str(self.record(key)))

    def test_the_record_belongs_to_admins_and_to_keys_of_agents(self):
        key, channel = self.agent_key(), self.create_key()
        path = f"{self.base}/keys/{key['id']}/changes"
        self.assertEqual(self.client.get(path).json(), [])
        self.assertEqual(self.client.get(f"{self.base}/keys/{channel['id']}/changes").status_code, 404)
        member = self.browser()
        self.assertEqual(member.get(path).status_code, 401)
        self.client.delete(f"{self.base}/keys/{key['id']}")
        self.assertEqual(self.client.get(path).status_code, 200, "a revoked key keeps its record")

    def test_the_worker_removes_old_records_and_keeps_the_rest(self):
        key = self.agent_key(permissions=["assistant.write"])
        for text in ("One", "Two"):
            self.read(key["key"], "update_instructions", instructions=text)
        days = self.settings.sign_in_audit_days
        with self.database() as db:
            db.execute("update key_actions set created_at = %s where id = (select min(id) from key_actions)",
                       ((datetime.now(timezone.utc) - timedelta(days=days, minutes=1)).isoformat(),))
        stopped = Event()
        with patch.object(stopped, "wait", side_effect=lambda _: stopped.set()):
            maintain(self.services, stopped)
        self.assertEqual(len(self.record(key)), 1)

    def test_an_agent_that_disconnects_does_not_leave_a_half_made_version(self):
        import anyio

        place, key = self.prepare(), self.agent_key(permissions=["versions.publish"])
        copying, go_on, original = Event(), Event(), self.services.vectors.publish_snapshot

        def slow(*args):
            copying.set()
            go_on.wait(20)
            return original(*args)

        async def leave(client):
            async with anyio.create_task_group() as group:
                group.start_soon(client.call_tool, "publish_draft", self.filled("publish_draft", place))
                await anyio.to_thread.run_sync(copying.wait)
                go_on.set()
                group.cancel_scope.cancel()

        with patch.object(self.services.vectors, "publish_snapshot", side_effect=slow):
            self.agent(key["key"], leave)
            deadline = monotonic() + 15
            while self.record(key) != [("publish_draft", "v2: By an agent", "done")]:
                self.assertLess(monotonic(), deadline, self.record(key))
                sleep(0.05)
        self.assertEqual(self.client.get(f"{self.base}/versions").json()[0]["name"], "By an agent")


class PublishTests(ChangeCase):
    def setUp(self):
        super().setUp()
        self.place = self.prepare()
        self.key = self.agent_key(permissions=["versions.publish", "channels.manage", "assistant.read"])
        self.versions = f"{self.base}/versions"

    def publish(self, name="By an agent", channel_ids=None):
        return self.ask(self.key["key"], "publish_draft", name=name, channel_ids=self.following() if channel_ids is None else channel_ids)

    def test_the_agent_must_name_the_channels_that_change(self):
        web, api = (next(item["id"] for item in self.channels_of() if item["kind"] == kind) for kind in ("web", "api"))
        copied = self.services.vectors.snapshots(self.org_id)
        for wrong in ([], [web], [web, api, "other"]):
            text, failed = self.publish(channel_ids=wrong)
            self.assertTrue(failed)
            self.assertIn(f"Web chat ({web})", text)
            self.assertIn(f"API ({api})", text)
        self.assertEqual(len(self.client.get(self.versions).json()), 1)
        self.assertEqual(self.services.vectors.snapshots(self.org_id), copied)
        text, failed = self.publish(channel_ids=[api, web])
        self.assertFalse(failed, text)
        done = json.loads(text)
        self.assertEqual((done["number"], done["passages"], {item["id"] for item in done["serving"]}, done["removed_versions"]),
                         (2, 1, {web, api}, []))

    def test_a_pinned_channel_keeps_its_version(self):
        self.read(self.key["key"], "update_channel", channel_id=self.place["web"], version=1)
        text, failed = self.publish()
        self.assertFalse(failed, text)
        self.assertEqual([item["name"] for item in json.loads(text)["serving"]], ["API"])
        web = next(item for item in self.channels_of() if item["id"] == self.place["web"])
        self.assertEqual((web["version"], web["version_pin"]), (1, 1))
        changed = self.read(self.key["key"], "update_channel", channel_id=self.place["web"], version="latest")
        self.assertEqual((changed["channel"]["version"], changed["previous"]["version"]), (2, 1))

    def test_visitors_keep_the_tools_that_read(self):
        self.web_tools(limit=2)
        orders = self.connector()
        choice = {"web": ["search_web"], "web_call_limit": 2, "operations": [{"connector_id": orders["id"], "name": "lookup"}]}
        self.make("With tools", tools=choice)
        text, failed = self.publish()
        self.assertFalse(failed, text)
        before, after = self.stored(2), self.stored(3)
        self.assertEqual(after, before)
        self.assertEqual((after["web"], len(after["operations"])), (["search_web"], 1))

    def test_a_tool_that_changes_data_needs_a_person(self):
        with self.database() as db:
            db.execute("update versions set tools = %s where org_id = %s", (json.dumps({
                "knowledge": True, "web": [], "web_call_limit": 3, "operations": [{
                    "connector_id": "a" * 32, "connector_name": "Orders", "kind": "api", "name": "request",
                    "definition": {"request": {"method": "POST"}}}]}), self.org_id))
        with patch.object(self.services.vectors, "publish_snapshot") as copied:
            text, failed = self.publish()
        self.assertTrue(failed)
        self.assertIn("Version 1 has tools that can change data (Orders: request), so a person must publish in AskBase", text)
        copied.assert_not_called()

    def test_a_channel_switched_on_during_the_copy_is_named(self):
        self.client.patch(self.channel_url("api"), json={"enabled": False}).raise_for_status()
        original = self.services.vectors.publish_snapshot

        def copy(*args):
            self.client.patch(self.channel_url("api"), json={"enabled": True}).raise_for_status()
            return original(*args)

        with patch.object(self.services.vectors, "publish_snapshot", side_effect=copy):
            text, failed = self.publish()
        self.assertFalse(failed, text)
        self.assertEqual({item["name"] for item in json.loads(text)["serving"]}, {"Web chat", "API"})

    def test_two_publishes_at_once_never_share_a_number(self):
        following = self.following()
        with ThreadPoolExecutor(2) as pool:
            found = list(pool.map(lambda name: self.publish(name, following), ("One", "Two")))
        numbers = [json.loads(text)["number"] for text, failed in found if not failed]
        self.assertTrue(numbers)
        self.assertEqual(sorted(numbers), list(range(2, 2 + len(numbers))))
        self.assertEqual([item["number"] for item in self.client.get(self.versions).json()], [*sorted(numbers, reverse=True), 1])

    def test_the_first_version_reads_the_knowledge_only_and_a_name_is_used_once(self):
        other = self.create_org("Beta")
        self.upload(org_id=other)
        key = self.agent_key(org_id=other, permissions=["versions.publish"])["key"]
        self.assertEqual(self.read(key, "publish_draft", name="First", channel_ids=[])["number"], 1)
        self.assertEqual((self.stored(1, other)["knowledge"], self.stored(1, other)["web"]), (True, []))
        self.assertIn("name", self.refused(key, "publish_draft", name="First", channel_ids=[]))

    def test_versions_removed_to_make_room_are_named(self):
        self.services.versions.retention = 1
        self.assertEqual(json.loads(self.publish()[0])["removed_versions"], [1])


class SourceTests(ChangeCase):
    def test_a_source_goes_only_with_its_id_and_its_name_and_versions_keep_it(self):
        place, key = self.prepare(), self.reader()
        before = self.state(self.org_id)["documents"]
        self.assertIn("another name", self.refused(key, "remove_source", source_id=place["document"], name="Policy.md"))
        self.assertIn("no website or document", self.refused(key, "remove_source", source_id="other", name="policy.md"))
        self.assertEqual(self.state(self.org_id)["documents"], before)
        self.read(key, "remove_source", source_id=place["document"], name="policy.md")
        self.assertEqual(self.read(key, "list_sources")["items"], [])
        answer = AgentCase.respond(self, self.create_key()["key"], "How long are returns accepted?").json()
        self.assertEqual((answer["status"], answer["citations"][0]["filename"]), ("answered", "policy.md"))

    def test_adding_the_same_thing_again_returns_the_one_that_is_there(self):
        self.upload()
        key = self.agent_key(permissions=["knowledge.write", "knowledge.read"])["key"]
        for name, arguments in (("add_website", {"url": "https://docs.example.org/help"}),
                                ("add_website", {"url": "https://docs.example.org/", "pages": 20}),
                                ("add_document", {"name": "note.txt", "text": "Open on Sunday."})):
            first, again = self.read(key, name, **arguments), self.read(key, name, **arguments)
            self.assertEqual((first["id"], first["already_existed"], again["already_existed"]), (again["id"], False, True))
        self.assertEqual({item["name"] for item in self.read(key, "list_sources")["items"]},
                         {"policy.md", "note.txt", "https://docs.example.org/help", "https://docs.example.org/"})
        for url in ("file:///etc/passwd", "https://user:pass@example.org/", "not an address"):
            self.refused(key, "add_website", url=url)
        self.assertIn("2 MiB", self.refused(key, "add_document", name="big.md", text="x" * (2 * 1024 * 1024 + 1)))
        self.assertEqual(self.read(key, "add_document", name="../../etc/passwd", text="Text")["name"], "passwd.md")

    def test_instructions_can_be_put_back(self):
        key = self.agent_key(permissions=["assistant.write"])["key"]
        self.client.patch(self.assistant_url, json={"instructions": "Old"})
        before = self.client.get(self.assistant_url).json()
        self.assertEqual(self.read(key, "update_instructions", instructions="New")["previous"], "Old")
        self.read(key, "update_instructions", instructions="Old")
        after = self.client.get(self.assistant_url).json()
        self.assertEqual({**after, "updated_at": 0}, {**before, "updated_at": 0})


class EvaluationTests(ChangeCase):
    def test_a_suggested_question_waits_for_a_person(self):
        place, key = self.prepare(), self.agent_key(permissions=["evaluations.run"])["key"]
        body = self.filled("suggest_test_question", place)
        self.assertIn("status", self.refused(key, "suggest_test_question", status="approved", **body))
        self.assertEqual(self.read(key, "suggest_test_question", **body)["status"], "pending")
        self.assertEqual(self.read(key, "suggest_test_question", question="Anything?", not_covered=True)["status"], "pending")
        with self.database() as db:
            self.assertEqual(db.execute("select origin, status, expects, count(*) from evaluation_questions group by 1, 2, 3 order by 1, 3").fetchall(),
                             [("agent", "pending", "answer", 1), ("agent", "pending", "not_covered", 1), ("written", "approved", "answer", 1)])

    def test_a_suggested_question_can_name_a_tool(self):
        self.prepare()
        orders = self.connector()
        key = self.agent_key(permissions=["evaluations.run"])["key"]
        question = {"question": "Where is order 42?", "good_answer": "It is open."}
        self.read(key, "suggest_test_question", **question, expected_tool="orders", expected_details={"number": "42"})
        saved = self.client.get(f"{self.base}/evaluations/questions", params={"status": "pending"}).json()["items"][0]
        self.assertEqual(saved["expected_tool"], {"key": f"api.{orders['id']}.lookup", "label": "Orders", "details": {"number": "42"}})
        for wrong, reason in (({"expected_tool": "Delete everything"}, "no tool with exactly this name"),
                              ({"expected_details": {"number": "42"}}, "Name the tool"),
                              ({"expected_tool": "Orders", "expected_details": {"colour": "red"}}, "no such detail")):
            self.assertIn(reason, self.refused(key, "suggest_test_question", **question, **wrong))

    def test_a_key_cannot_start_an_evaluation_that_changes_real_data(self):
        self.prepare()
        made = self.client.post(self.tools_url + "/connectors", json={
            "kind": "api", "name": "Notes", "url": "https://notes.example.org/notes", "method": "POST", "shared": True,
            "description": "Add a note", "fields": ["status"], "parameters": {"title": "string"}, "body": ["title"], "headers": {}})
        self.assertEqual(made.status_code, 201, made.text)
        item = made.json()["connector"]
        self.client.patch(f"{self.tools_url}/connectors/{item['id']}", json={
            "name": "request", "revision": item["revision"], "enabled": True}).raise_for_status()
        key = self.agent_key(permissions=["evaluations.run"])["key"]
        self.read(key, "run_evaluation")
        self.client.put(f"{self.base}/evaluations/tools/api.{item['id']}.request",
                        json={"mode": "real", "confirmed": True}).raise_for_status()
        self.assertEqual(self.refused(key, "run_evaluation"),
                         "Notes is on Real and changes data in tests. Only a person can start this evaluation, in AskBase.")
        self.read(key, "run_evaluation", target="v1")  # The version has no such tool.
        self.assertEqual(self.jobs.call_count, 2)

    def test_a_key_starts_ten_evaluations_a_day(self):
        self.prepare()
        key, other = self.agent_key(permissions=["evaluations.run"]), self.agent_key(permissions=["evaluations.run"])
        self.refused(key["key"], "run_evaluation", target="v9")  # What failed is not counted.
        for target in ("draft", "latest", "v1") * 3 + ("draft",):
            self.read(key["key"], "run_evaluation", target=target)
        self.assertEqual(self.jobs.call_count, EVALUATIONS_A_DAY)
        asked = len(self.provider.requests)
        self.assertEqual(self.refused(key["key"], "run_evaluation"),
                         "This key may do this 10 times a day. Try again tomorrow.")
        self.assertEqual((self.jobs.call_count, len(self.provider.requests)), (EVALUATIONS_A_DAY, asked))
        self.read(other["key"], "run_evaluation")
        with self.database() as db:
            db.execute("update key_actions set created_at = %s", ((datetime.now(timezone.utc) - timedelta(days=1, minutes=1)).isoformat(),))
        self.read(key["key"], "run_evaluation")


def serve(config, provider, port, copying):
    """A real API process that stops in the middle of copying the Draft."""
    from workspace import configure_provider

    configure_provider(provider)

    def stuck(*_):
        copying.set()
        sleep(60)

    with patch("app.repositories.vector_repository.VectorRepository.publish_snapshot", stuck):
        uvicorn.run(create_app(config), host="127.0.0.1", port=port, log_level="warning")


class KilledProcessTests(ChangeCase):
    def test_a_process_killed_during_a_change_leaves_a_record_that_it_started(self):
        import socket

        place, key = self.prepare(), self.agent_key(permissions=["versions.publish"])
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            port = free.getsockname()[1]
        spawn = get_context("spawn")
        copying = spawn.Event()
        child = spawn.Process(target=serve, args=(replace(self.settings), f"http://127.0.0.1:{self.provider.server_port}/api/v1", port, copying))
        child.start()
        self.addCleanup(lambda: (child.kill(), child.join(10)))
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                "params": {"name": "publish_draft", "arguments": self.filled("publish_draft", place)}}
        headers = {"Authorization": f"Bearer {key['key']}", "Accept": "application/json, text/event-stream"}

        def send():
            with httpx.Client(transport=httpx.HTTPTransport(retries=0), timeout=60) as client:
                deadline = monotonic() + 30
                while True:
                    try:
                        return client.post(f"http://127.0.0.1:{port}/mcp", json=body, headers=headers)
                    except httpx.ConnectError:
                        self.assertLess(monotonic(), deadline, "the server never started")
                        sleep(0.1)
                    except httpx.RemoteProtocolError:
                        return None

        with ThreadPoolExecutor(1) as pool:
            sent = pool.submit(send)
            self.assertTrue(copying.wait(40), "the server never got there")
            child.kill()
            child.join(10)
            self.assertIsNone(sent.result(20))
        self.assertEqual(self.record(key), [("publish_draft", "By an agent", "started")])
        self.assertEqual(len(self.client.get(f"{self.base}/versions").json()), 1)
        again = self.read(key["key"], "publish_draft", name="Again", channel_ids=place["following"])
        self.assertEqual(again["serving"][0]["version"], again["number"], "publishing works after the crash")
