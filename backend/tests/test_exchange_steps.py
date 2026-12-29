"""The tool calls behind a visitor's answer, as the organization sees them in Conversations."""
import asyncio
import json
from types import SimpleNamespace

import httpx
from langchain_core.messages import ToolMessage

import test_chat_forms as forms
from api_fixture import FakeApi
from app.agent_events.wire import Events, current_step
from support import call, chat_result, final
from test_auth import AuthCase
from test_version_tools import ToolVersionCase

DONE = "Returns take 30 days. [1]\n\nThanks, Ada. [2]"


def test_a_service_reply_stays_out_of_the_graph_state():
    """A trace may include that state, and the model's messages are part of it."""
    events = Events(lambda _: None, visible=False, public=True)

    async def refused(_):
        current_step.get()["reply"] = {"status": 422, "text": "private-detail"}
        return ToolMessage(content="It failed.", tool_call_id="call_1", status="error")

    request = SimpleNamespace(tool=SimpleNamespace(name="lead", metadata={}))
    message = asyncio.run(events.observer().awrap_tool_call(request, refused))
    assert events.steps[0]["reply"]["text"] == "private-detail"
    assert message.artifact["step"] == {key: value for key, value in events.steps[0].items() if key != "reply"}
    assert message.artifact["step"]["response"] == "It failed." and current_step.get() is None


class StepTests(ToolVersionCase, AuthCase):
    respond, leads, publish = forms.FormTests.respond, forms.FormTests.leads, forms.FormTests.publish

    def setUp(self):
        super().setUp()
        self.api = FakeApi(httpx.Response(201, json={"status": "Created"}))
        self.upload()
        item, self.tool = self.leads()
        self.publish(item)
        self.lead = call(self.tool, "call_2", name_firstName="Ada", email="ada@example.com", teamSize=12)

    def ask(self, *replies):
        self.provider.scripts[forms.SUBMITTED] = list(replies)
        response = self.web(question=forms.SUBMITTED)
        return response, chat_result(response)

    def saved(self, exchange_id, org_id=None):
        return self.client.get(f"{self.base_of(org_id or self.org_id)}/visitors/{exchange_id}")

    def response(self, exchange_id, step=0, org_id=None, client=None):
        return (client or self.client).get(f"{self.base_of(org_id or self.org_id)}/visitors/{exchange_id}/steps/{step}")

    def outline(self, item):
        return [(s["name"], s["label"], s["provider"], s["status"], s["count"]) for s in item["steps"]]

    def test_calls_are_kept_in_order_with_each_source_under_the_call_that_found_it(self):
        response, answer = self.ask(call("retrieve_knowledge", query="returns"), self.lead, final(DONE, [1, 2]))
        item = self.saved(answer["id"]).json()
        self.assertEqual(self.outline(item), [
            ("retrieve_knowledge", None, None, "complete", 1), (self.tool, "Leads", "Leads", "complete", 1)])
        self.assertEqual([(s["kind"], s["step"]) for s in item["sources"]], [("indexed", 0), ("tool", 1)])
        self.assertTrue(all(step["elapsed"] >= 0 for step in item["steps"]))
        # What the visitor typed is in the question only.
        for typed in ("Ada", "ada@example.com"):  # Spelled as typed: an id in hex can hold "ada" by chance.
            self.assertNotIn(typed, json.dumps([item["steps"], item["sources"]]))
        transcript = self.client.get(f"{self.base}/visitors/conversations/{item['conversation_id']}").json()
        self.assertEqual(transcript["exchanges"][0]["steps"], item["steps"])
        # Visitor activity is off: the team's record never reaches the visitor.
        self.assertEqual(answer["answer"], DONE)
        self.assertNotIn("steps", response.text)
        self.assertNotIn("tool.called", response.text)
        self.assertNotIn(self.tool, response.text)

    def test_visitors_who_may_see_activity_still_get_only_the_generic_record(self):
        self.client.patch(self.tools_url, json={"visitor_activity": True}).raise_for_status()
        response, answer = self.ask(call("retrieve_knowledge", query="returns"), self.lead, final(DONE, [1, 2]))
        self.assertEqual([(a["name"], a["input"], a["status"], sorted(a)) for a in answer["activity"]],
                         [("knowledge", {}, "complete", ["input", "name", "status", "toolCallId"])] * 2)
        self.assertNotIn(self.tool, response.text)
        self.assertEqual(len(self.saved(answer["id"]).json()["steps"]), 2)

    def test_each_call_opens_what_the_assistant_was_given(self):
        response, answer = self.ask(call("retrieve_knowledge", query="returns"), self.lead, final(DONE, [1, 2]))
        found, made = (self.response(answer["id"], step).json() for step in (0, 1))
        self.assertIn("30 days", json.loads(found["response"])[0]["text"])
        row, = json.loads(made["response"])
        self.assertEqual((row["source"], json.loads(row["text"])), ("Leads · request", {"status": "Created"}))
        self.assertEqual((found["reply"], made["reply"]), (None, None))
        self.assertNotIn('"response"', response.text)
        self.assertNotIn('"response"', self.saved(answer["id"]).text, "loaded only when a call is opened")

    def test_a_refusal_keeps_the_service_reply_for_admins_only(self):
        self.api.replies = [httpx.Response(422, json={"error": "private-detail"})]
        response, answer = self.ask(self.lead, final("That did not work.", [], "conversation"))
        item = self.saved(answer["id"])
        self.assertEqual((self.outline(item.json()), item.json()["sources"]), ([(self.tool, "Leads", "Leads", "failed", None)], []))
        opened = self.response(answer["id"]).json()
        self.assertIn("HTTP 422", opened["response"])
        self.assertEqual(opened["reply"], {"status": 422, "text": '{"error": "private-detail"}', "withheld": None})
        member = self.response(answer["id"], client=self.join("mia@example.com")).json()
        self.assertEqual(member, {**opened, "reply": {"status": 422, "text": None, "withheld": "role"}})
        # Neither the model, the visitor nor the transcript is given the service's own words.
        for text in (json.dumps(self.provider.requests, default=str), response.text, item.text, member["response"]):
            self.assertNotIn("private-detail", text)

    def test_a_service_reply_is_cut_and_never_kept_with_a_credential(self):
        for reply, expected in (
            (httpx.Response(400, json={"echo": "key test-credential"}), {"status": 400, "text": None, "withheld": "credential"}),
            (httpx.Response(400, text="key test-credential"), {"status": 400, "text": None, "withheld": "credential"}),
            (httpx.Response(503, text="é" * 5000), {"status": 503, "text": "é" * 2000, "withheld": None}),
            (httpx.Response(400, content=b'{"bad": "\\ud800"}'), {"status": 400, "text": '{"bad": "?"}', "withheld": None}),
            (httpx.Response(400), {"status": 400, "text": "", "withheld": None}),
        ):
            with self.subTest(reply=expected):
                self.api.replies = [reply]
                _, answer = self.ask(self.lead, final("That did not work.", [], "conversation"))
                self.assertEqual(self.response(answer["id"]).json()["reply"], expected)
                with self.database() as db:
                    self.assertNotIn("test-credential", str(db.execute("select steps from visitor_exchanges").fetchall()))

    def test_a_response_follows_the_activity_setting_the_organization_and_the_call(self):
        _, answer = self.ask(call("retrieve_knowledge", query="returns"), final("30 days. [1]", [1]))
        self.assertEqual(self.response(answer["id"]).status_code, 200)
        self.assertEqual(self.response(answer["id"], 1).status_code, 404)
        self.assertEqual(self.response(answer["id"], org_id=self.create_org("Globex")).status_code, 404)
        self.assertEqual(self.response(answer["id"], client=self.browser()).status_code, 401)
        # An answer saved before responses were kept says so.
        with self.database() as db:
            db.execute("""update visitor_exchanges set steps = '[{"name": "retrieve_knowledge", "status": "complete"}]'""")
            db.commit()
        self.assertEqual(self.response(answer["id"]).json(), {"response": None, "reply": None})
        self.client.patch(self.tools_url, json={"workspace_activity": False}).raise_for_status()
        self.assertEqual(self.response(answer["id"]).status_code, 404)

    def test_a_passage_found_twice_stays_under_the_first_call(self):
        _, answer = self.ask(call("retrieve_knowledge", query="returns"),
                             call("retrieve_knowledge", "call_2", query="days"), final("30 days. [1]", [1]))
        item = self.saved(answer["id"]).json()
        self.assertEqual([step["count"] for step in item["steps"]], [1, 0])
        self.assertEqual([source["step"] for source in item["sources"]], [0])

    def test_the_workspace_activity_setting_hides_the_calls_and_keeps_the_sources(self):
        _, answer = self.ask(call("retrieve_knowledge", query="returns"), final("30 days. [1]", [1]))
        for visible, steps in ((False, 0), (True, 1)):
            self.client.patch(self.tools_url, json={"workspace_activity": visible}).raise_for_status()
            for item in (self.saved(answer["id"]).json(), self.client.get(f"{self.base}/visitors").json()["items"][0]):
                self.assertEqual((len(item["steps"]), len(item["sources"])), (steps, 1))

    def test_another_organization_cannot_read_the_calls(self):
        _, answer = self.ask(call("retrieve_knowledge", query="returns"), final("30 days. [1]", [1]))
        other = self.create_org("Globex")
        self.assertEqual(self.saved(answer["id"], other).status_code, 404)
        self.assertEqual(self.client.get(f"{self.base_of(other)}/visitors").json()["items"], [])

    def test_an_answer_without_tools_has_no_calls(self):
        _, answer = self.ask(final("Hello, Ada.", [], "conversation"))
        self.assertEqual(self.saved(answer["id"]).json()["steps"], [])
