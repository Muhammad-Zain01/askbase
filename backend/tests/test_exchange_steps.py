"""The tool calls behind a visitor's answer, as the organization sees them in Conversations."""
import json

import httpx

import test_chat_forms as forms
from api_fixture import FakeApi
from support import call, chat_result, final
from test_version_tools import ToolVersionCase

DONE = "Returns take 30 days. [1]\n\nThanks, Ada. [2]"


class StepTests(ToolVersionCase):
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
        self.assertNotIn("ada", json.dumps([item["steps"], item["sources"]]).casefold())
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

    def test_a_refused_write_is_kept_as_failed_without_the_service_reply(self):
        self.api.replies = [httpx.Response(422, json={"error": "private-detail"})]
        _, answer = self.ask(self.lead, final("That did not work.", [], "conversation"))
        item = self.saved(answer["id"]).json()
        self.assertEqual((self.outline(item), item["sources"]), ([(self.tool, "Leads", "Leads", "failed", None)], []))
        self.assertNotIn("private-detail", json.dumps(item))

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
