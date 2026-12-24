"""Forms in Web chat and Widget: the model names a tool, the server supplies its saved fields, and the submitted values
arrive as an ordinary question."""
import json

import httpx
import pytest

from app.schemas.rag import ModelAnswer
from app.services.agent_service import NO_ANSWER
from app.tools.prompts import CHANNEL_FORMATTING, FORM_INSTRUCTION
from app.tools.remote import form_fields
from api_fixture import FakeApi
from support import call, chat_result, final
from test_version_tools import ToolVersionCase

FORM_LINE = FORM_INSTRUCTION.split("{names}")[0]
ASK = "I want a quote"
SUBMITTED = "First name: Ada\nEmail: ada@example.com\nTeam size: 12"
FIELDS = [
    {"label": "First name", "type": "string", "required": True},
    {"label": "Email", "type": "string", "required": True},
    {"label": "Team size", "type": "integer", "required": False},
]


def parameters(required=(), **kinds):
    return {"properties": {name.replace("__", "."): {"type": kind} for name, kind in kinds.items()}, "required": list(required)}


def labels(**kinds):
    return [field.label for field in form_fields(parameters(**kinds))]


def test_labels_are_the_plain_last_name_and_the_full_path_only_when_two_match():
    assert labels(name__firstName="string", work_email="string", teamSize="integer") == ["First name", "Work email", "Team size"]
    assert labels(company__name="string", person__name="string", city="string") == ["Company name", "Person name", "City"]
    assert labels(aB="string", a_b="string") == ["aB", "a_b"]


def test_a_single_value_or_a_required_true_or_false_has_no_form():
    assert form_fields(parameters(number="integer")) is None
    assert form_fields(parameters(number="integer", all="boolean")) is None
    assert form_fields(parameters(["all"], a="string", b="string", all="boolean")) is None
    assert labels(a="string", b="number", all="boolean") == ["A", "B"]


@pytest.mark.parametrize("form", [None, 1, {"tool": "x"}, ["x"]])
def test_a_malformed_form_never_costs_the_reply(form):
    reply = {"answer": "Hi", "citation_ids": [], "kind": "conversation", "form": form}
    assert ModelAnswer.model_validate_json(json.dumps(reply)).form is None


def asking(form, answer="Please share your details.", kind="conversation", ids=()):
    reply = final(answer, list(ids), kind)
    return {**reply, "content": json.dumps({**json.loads(reply["content"]), "form": form})}


class FormTests(ToolVersionCase):
    def setUp(self):
        super().setUp()
        self.api = FakeApi(httpx.Response(201, json={"status": "Created"}))
        self.upload()

    def respond(self, request):
        self.sent.append(request)
        return self.api(request)

    def leads(self, org_id=None, enabled=True):
        base = self.base_of(org_id or self.org_id) + "/tools/connectors"
        made = self.client.post(base, json={
            "kind": "api", "name": "Leads", "url": "https://leads.example.org/people", "method": "POST", "shared": True,
            "description": "Create a lead", "fields": ["status"],
            "parameters": {"name.firstName": "string", "email": "string", "teamSize": "integer"},
            "body": ["name.firstName", "email", "teamSize"], "optional": ["teamSize"],
            "headers": {"X-Api-Key": "test-credential"}})
        self.assertEqual(made.status_code, 201, made.text)
        item = made.json()["connector"]
        self.assertEqual(self.client.patch(f"{base}/{item['id']}", json={
            "name": "request", "revision": item["revision"], "enabled": enabled}).status_code, 204)
        return item, item["tools"][0]["model_name"]

    def publish(self, item):
        self.make("Leads", {"knowledge": True, "web": [], "operations": [{"connector_id": item["id"], "name": "request"}]})
        self.share(True)

    def system(self):
        return self.provider.requests[-1][1]["messages"][0]["content"]

    def test_the_form_is_the_saved_fields_and_submitting_it_makes_the_existing_call_once(self):
        item, name = self.leads()
        self.publish(item)
        self.provider.scripts[ASK] = [asking(name)]
        response = self.web(question=ASK)
        asked = chat_result(response)
        self.assertEqual((asked["answer"], asked["form"]), ("Please share your details.", FIELDS))
        for private in (name, "leads.example.org", "Create a lead", "X-Api-Key"):
            self.assertNotIn(private, response.text)
        self.assertIn(name, self.system().split(FORM_LINE)[1])
        self.assertEqual(self.sent, [])

        self.provider.scripts[SUBMITTED] = [
            call(name, name_firstName="Ada", email="ada@example.com", teamSize=12), final("Thanks, Ada.", [], "conversation")]
        done = chat_result(self.client.post(f"{self.public()}/chat", json={
            "question": SUBMITTED, "previous_exchange_id": asked["id"]}))
        self.assertEqual((done["answer"], "form" in done), ("Thanks, Ada.", False))
        self.assertEqual(self.api.methods, ["POST"])
        self.assertEqual(self.api.body(), {"name": {"firstName": "Ada"}, "email": "ada@example.com", "teamSize": 12})

    def test_a_reply_that_also_answers_or_finds_nothing_keeps_its_form(self):
        item, name = self.leads()
        self.publish(item)
        search = call("retrieve_knowledge", query="returns")
        for answer, kind, ids, status in (
            ("Yes, within 30 days. [1] Please share your details.", "answer", [1], "answered"),
            ("I could not find that. Please share your details.", "insufficient_information", [], "no_answer"),
        ):
            self.provider.scripts[ASK] = [search, asking(name, answer, kind, ids)]
            reply = chat_result(self.web(question=ASK))
            self.assertEqual((reply["answer"], reply["status"], reply.get("form")), (answer, status, FIELDS))

    def test_a_reply_that_cannot_be_shown_loses_its_form(self):
        item, name = self.leads()
        self.publish(item)
        self.provider.scripts[ASK] = [asking(name, "Yes, we do. [9] Please share your details.", "answer", [9])]
        reply = chat_result(self.web(question=ASK))
        self.assertEqual((reply["answer"], "form" in reply), (NO_ANSWER, False))

    def test_a_form_never_follows_a_change_that_was_sent(self):
        item, name = self.leads()
        self.publish(item)
        self.provider.scripts[SUBMITTED] = [
            call(name, name_firstName="Ada", email="ada@example.com", teamSize=12), asking(name, "Done.")]
        self.assertNotIn("form", chat_result(self.web(question=SUBMITTED)))
        self.assertEqual(self.api.methods, ["POST"])

    def test_an_unknown_foreign_or_removed_tool_keeps_the_text_without_a_form(self):
        item, name = self.leads()
        other = self.create_org("Globex")
        _, foreign = self.leads(other)
        self.assertNotEqual(name, foreign)
        self.publish(item)
        for wrong in (foreign, "retrieve_knowledge", "Leads", ""):
            self.provider.scripts[ASK] = [asking(wrong)]
            answer = chat_result(self.web(question=ASK))
            self.assertEqual((answer["answer"], "form" in answer), ("Please share your details.", False), wrong)
        self.provider.scripts[ASK] = [asking(name)]
        self.assertEqual(self.client.delete(f"{self.tools_url}/connectors/{item['id']}").status_code, 204)
        self.assertNotIn("form", chat_result(self.web(question=ASK)))
        self.assertNotIn(FORM_LINE, self.system())

    def test_a_tool_the_version_did_not_choose_has_no_form(self):
        _, name = self.leads()
        self.make("Knowledge only", {"knowledge": True, "web": [], "operations": []})
        self.share(True)
        self.provider.scripts[ASK] = [asking(name)]
        self.assertNotIn("form", chat_result(self.web(question=ASK)))
        self.assertNotIn(FORM_LINE, self.system())

    def test_only_web_chat_and_widget_get_forms_and_markdown_guidance(self):
        item, name = self.leads()
        self.publish(item)
        self.provider.scripts[ASK] = [asking(name)]
        self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).raise_for_status()
        self.client.patch(self.channel_url("widget"), json={"enabled": True}).raise_for_status()
        widget = f"/api/v1/public/widgets/{self.channel_id('widget')}/chat"
        for response in (self.web(question=ASK), self.client.post(widget, json={"question": ASK})):
            self.assertEqual(chat_result(response)["form"], FIELDS)
            self.assertIn(CHANNEL_FORMATTING["hosted"], self.system())

        key = self.create_key()["key"]
        api = self.client.post("/api/v1/responses", json={"question": ASK}, headers={"Authorization": f"Bearer {key}"})
        self.assertEqual(api.status_code, 200, api.text)
        self.assertNotIn("form", api.json())
        self.assertNotIn(FORM_LINE, self.system())
        self.assertNotIn(CHANNEL_FORMATTING["hosted"], self.system())
        for target in ("draft", "v1"):
            draft = self.client.post(f"{self.base}/chat", json={"question": ASK, "target": target})
            self.assertNotIn("form", chat_result(draft))
            self.assertNotIn(FORM_LINE, self.system())
            self.assertNotIn(CHANNEL_FORMATTING["hosted"], self.system())
