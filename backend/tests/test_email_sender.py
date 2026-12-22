"""The sender of an email answers for their own name and address: a tool may use both without asking for them again."""
import json
from unittest.mock import patch

import httpx
import pytest

from app.channels.gmail import MAX_NAME, parse
from app.tools.prompts import ANSWER_PROMPT
from api_fixture import PUBLIC, FakeApi
from channel_fixture import inbound
from gmail_fixture import ANN, BOB, email
from support import call, chat_result, final
from test_gmail import GmailCase

WANTS = "I want the lead management system for my company"
DONE = final("Thanks Muhammad Zain, our team will write to ann@example.com.", [], "conversation")
ASKS = final("What is your last name?", [], "conversation")


@pytest.mark.parametrize(("header", "name"), [
    (f"Muhammad Zain <{ANN}>", "Muhammad Zain"),
    (f'"Zain, Muhammad" <{ANN}>', "Zain, Muhammad"),
    (f"=?utf-8?q?Zo=C3=AB_M=C3=BCller?= <{ANN}>", "Zoë Müller"),
    (ANN, None),
    (f'"{ANN}" <{ANN}>', None),
    (f'"  " <{ANN}>', None),
    (f"{'a' * 300} <{ANN}>", "a" * MAX_NAME),
])
def test_the_name_is_what_the_sender_shows_and_an_address_is_not_a_name(header, name):
    message = parse(email().replace(f"From: {ANN}".encode(), f"From: {header}".encode()), 1, 1, "bot@example.com")
    assert (message.sender, message.reply["to"], message.reply["name"]) == (ANN, ANN, name)


class SenderTests(GmailCase):
    def setUp(self):
        super().setUp()
        self.api = FakeApi(httpx.Response(201, json={"status": "Created"}))
        self.enterContext(patch("app.tools.outbound.public_addresses", return_value=[PUBLIC]))
        self.enterContext(patch("app.tools.outbound.httpx.AsyncHTTPTransport", side_effect=lambda **_: httpx.MockTransport(self.api)))
        self.live(users=[])
        self.check()
        made = self.client.post(f"{self.base}/tools/connectors", json={
            "kind": "api", "name": "Leads", "url": "https://leads.example.org/people", "method": "POST", "shared": True,
            "description": "Create a lead", "fields": ["status"],
            "parameters": {"name.firstName": "string", "name.lastName": "string", "email": "string"},
            "body": ["name.firstName", "name.lastName", "email"], "headers": {"X-Api-Key": "test-credential"}})
        self.assertEqual(made.status_code, 201, made.text)
        item = made.json()["connector"]
        self.client.patch(f"{self.base}/tools/connectors/{item['id']}", json={
            "name": "request", "revision": item["revision"], "enabled": True}).raise_for_status()
        self.client.post(f"{self.base}/versions", json={"name": "Leads", "tools": {
            "knowledge": True, "web": [], "operations": [{"connector_id": item["id"], "name": "request"}]}}).raise_for_status()
        self.tool = item["tools"][0]["model_name"]

    def lead(self, first="Muhammad", last="Zain", address=ANN):
        return call(self.tool, name_firstName=first, name_lastName=last, email=address)

    def receive(self, sender, body, *replies, **fields):
        self.provider.scripts[body] = list(replies)
        self.mail.deliver(sender=sender, body=body, **fields)
        self.check()
        self.deliver_all()
        return self.provider.requests[-1][1]["messages"]

    def test_one_email_creates_the_lead_once_and_gets_one_reply(self):
        messages = self.receive(f"Muhammad Zain <{ANN}>", WANTS, self.lead(), DONE)
        self.assertEqual(self.api.methods, ["POST"])
        self.assertEqual(self.api.body(), {"name": {"firstName": "Muhammad", "lastName": "Zain"}, "email": ANN})
        sent, = self.mail.sent
        self.assertEqual(sent["to"], [ANN])
        self.assertIn("Thanks Muhammad Zain", sent["message"].get_content())
        # The details stand beside the email's own text, and the system prompt never holds them.
        at = next(i for i, message in enumerate(messages) if message["content"] == WANTS)
        self.assertEqual(messages[at - 1]["role"], "user")
        self.assertEqual(json.loads(messages[at - 1]["content"].splitlines()[-1]), {"email": ANN, "name": "Muhammad Zain"})
        self.assertNotIn("Muhammad", messages[0]["content"])
        self.assertNotIn(ANN, messages[0]["content"])
        self.assertNotIn("sender", ANSWER_PROMPT.casefold())
        self.assertEqual(self.query("select question from visitor_exchanges where org_id = %s", self.org_id), [(WANTS,)])

    def test_a_missing_name_is_asked_for_and_never_taken_from_the_address(self):
        messages = self.receive(ANN, WANTS, self.lead("Ann", "Example"), ASKS)
        self.assertIn("Nothing was sent", messages[-1]["content"])
        self.assertEqual((self.api.requests, len(self.mail.sent)), ([], 1))
        self.receive(ANN, "I am Muhammad Zain", self.lead(), DONE, message_id="<m2@example.com>", references="<m1@example.com>")
        self.assertEqual(self.api.body(), {"name": {"firstName": "Muhammad", "lastName": "Zain"}, "email": ANN})
        self.assertEqual(self.api.methods, ["POST"])

    def test_the_message_and_the_sender_together_can_state_every_value(self):
        self.receive(f"Muhammad <{ANN}>", "Quote please, my last name is Zain", self.lead(), DONE)
        self.assertEqual(self.api.methods, ["POST"])

    def test_another_person_in_the_thread_answers_only_for_themselves(self):
        self.receive(f"Muhammad Zain <{ANN}>", WANTS, self.lead(), DONE)
        self.receive(f"Bob Ray <{BOB}>", "Add me too", self.lead(), ASKS,
                     message_id="<m2@example.com>", references="<m1@example.com>")
        self.assertEqual(self.api.methods, ["POST"], "the first sender's details are not the second's")

    def test_channels_without_a_known_sender_still_need_the_values_in_the_message(self):
        self.share(True)
        self.provider.scripts[WANTS] = [self.lead(), ASKS]
        web = chat_result(self.client.post(f"{self.public()}/chat", json={"question": WANTS}))
        self.assertEqual((web["answer"], self.api.requests), ("What is your last name?", []))
        self.assertFalse(any("person who sent" in str(m["content"]) for m in self.provider.requests[-1][1]["messages"]))
        self.assertIsNone(inbound().reply)
