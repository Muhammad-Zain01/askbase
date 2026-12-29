"""Monid: a key connects it, and workspace Draft chat finds, reads and runs its data tools within fixed limits."""
import asyncio
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import httpx
import pytest
from fastapi.testclient import TestClient

from app.application import create_app
from app.core.errors import ServiceError
from app.tools import monid as agent
from app.tools.apps import monid
from app.tools.apps.errors import Notice
from app.tools.practice import ToolTest
from app.tools.private_text import copied
from app.tools.runtime import MAX_GUIDANCE_BYTES
from monid_fixture import KEY, REVIEWS, STOCK, FakeMonid, card, price, refusal
from support import PASSWORD, call, chat_result, final
from test_version_tools import ToolVersionCase

TOOLS = {"monid_discover", "monid_inspect", "monid_run"}
QUESTION = "What do reviews say about Blue Door Cafe in Oslo?"
PLACE = json.dumps({"body": {"place": "Blue Door Cafe Oslo", "limit": 5}})
NOT_FOUND = final("I could not find that.", [], "insufficient_information")


def discover(query="place reviews", call_id="d1"):
    return call("monid_discover", call_id, query=query)


def inspect(tool=REVIEWS, call_id="i1"):
    return call("monid_inspect", call_id, provider=tool[0], endpoint=tool[1])


def run(given=PLACE, tool=REVIEWS, call_id="r1"):
    return call("monid_run", call_id, provider=tool[0], endpoint=tool[1], input=given)


def together(*messages):
    return {"role": "assistant", "content": None, "tool_calls": [item for message in messages for item in message["tool_calls"]]}


# The adapter alone.

@pytest.mark.parametrize("cost,text", [
    (price(0.001, "PER_RESULT"), "$0.001 per result"), (price(0), "free"), (None, "unknown"),
    (price(0.0012, "PER_RESULT", flatFee={"value": 0.012, "currency": "USD"}), "$0.0012 per result plus $0.012 per call"),
    (price(0.000001), "$0.000001 per call"),
])
def test_a_price_is_written_as_people_read_it(cost, text):
    assert monid.price_text(cost) == text


def test_tools_over_the_limit_too_slow_or_down_are_not_offered():
    rows, found = monid.cards([
        card("a", "/dear", "x", price(0.06)), card("b", "/at-limit", "x", price(0.05)),
        card("c", "/slow", "x", price(0.01), runTimeMs={"p50": 90000}), card("d", "/down", "x", price(0.01), status="outage"),
        card("e", "/unknown", "x", None, status="unknown"), {"provider": "f"}, "junk",
        {**card("g", "/paid", "x", price(0.01)), "alternatives": [{"endpoint": "/free", "price": price(0), "limits": "30/min"}]},
    ], 4000)
    assert [row["provider"] for row in rows] == ["b", "e", "g"]
    assert found == {("b", "/at-limit"), ("e", "/unknown"), ("g", "/paid"), ("g", "/free")}
    assert rows[2]["same_tool_at_another_price"] == [{"endpoint": "/free", "price": "free", "limits": "30/min"}]


def test_a_long_list_and_a_large_form_are_shortened_to_fit():
    rows, _ = monid.cards([card(str(n), "/x", "word " * 100, price(0.01)) for n in range(30)], 2000)
    assert 0 < len(rows) < 30 and len(monid.dumps(rows).encode()) <= 2000
    fields = {f"option{n}": {"type": "string", "description": "é" * 300} for n in range(200)}
    schema = {"type": "object", "required": ["option199"], "properties": fields}
    reply = {"provider": "p", "endpoint": "/e", "description": "d", "price": None, "input": {"body": schema}}
    text = monid.described(reply, 4000)
    shown = json.loads(text)["input"]["body"]
    assert len(text.encode()) <= 4000 and "option199" in shown["properties"] and shown["more_optional_fields"] > 0
    assert schema["properties"].keys() == fields.keys()


@pytest.mark.parametrize("given,problem", [
    ('{"body":{"place":"x"}}', None), ('{"body":{"place":"x","limit":5}}', None), ('{"body":{"place":"x","limit":5.0}}', None),
    ('{"body":{"place":"x"},"queryParams":{}}', None),
    ("{}", "needs place"), ("", "needs place"), ('{"body":{}}', "needs place"), ('{"body":{"place":5}}', "type string"),
    ('{"body":{"place":"x","limit":"5"}}', "type integer"), ('{"body":{"place":"x","limit":true}}', "type integer"),
    ('{"body":{"place":"x","limit":51}}', "at most 50"), ('{"body":{"place":"x","limit":0}}', "at least 1"),
    ('{"body":{"place":"x","sort":"best"}}', "one of newest, rating"), ('{"body":{"place":"x","web":1}}', "no field web"),
    ('{"queryParams":{"place":"x"}}', "takes no queryParams"), ('{"other":{}}', "takes no other"),
    ("not json", "must be JSON"), ("[]", "must be JSON"), ('{"body":"x"}', "must be JSON"),
])
def test_an_input_is_checked_against_the_fields_before_anything_is_spent(given, problem):
    fields = {"body": FakeMonid().catalog[REVIEWS]["input"]["body"]}
    if problem is None:
        assert monid.parsed(given, fields)["body"]["place"] == "x"
    else:
        with pytest.raises(Notice, match=problem):
            monid.parsed(given, fields)


def test_nested_values_and_unusual_schemas_are_read_safely():
    schema = {"type": "object", "properties": {"terms": {"type": "array", "items": {"type": "string"}}, "any": True,
                                               "maybe": {"type": ["string", "null"]}, "odd": {"type": "mystery"}}}
    assert monid.mistake(schema, {"terms": ["a"], "any": 1, "maybe": None, "odd": 3}, "body") is None
    assert "body.terms[1] must be of type string" in monid.mistake(schema, {"terms": ["a", 2]}, "body")
    assert monid.mistake({"type": "object", "properties": {"a": {}}, "additionalProperties": True}, {"b": 1}, "body") is None


def test_links_and_identifiers_make_way_for_what_people_wrote():
    token = "https://images.example/" + "aB3_" * 60
    output = {"results": [{"id": "Ci9D" * 21, "text": f"Review {n}: the crust is thin and the queue moves fast.", "rating": 5,
                           "images": [token] * 4} for n in range(20)]}
    text = monid.evidence(output, 1500)
    assert len(text) <= 1500 and text.count("the crust is thin") >= 5 and "images.example" not in text and "Ci9D" not in text
    assert token in monid.evidence({"link": token}, 1500)  # Nothing is left out while everything fits.
    assert "京" * 90 in monid.evidence({"text": "京" * 90, "more": "word " * 400}, 1500)


def test_data_is_kept_whole_when_it_fits_and_shortened_when_it_does_not():
    assert json.loads(monid.evidence({"a": None, "b": [], "c": "", "d": {"e": None}, "f": 0, "g": False}, 6000)) == {"f": 0, "g": False}
    assert monid.evidence({"a": [None, {}]}, 6000) == "" and monid.evidence(None, 6000) == "" and monid.evidence([], 6000) == ""
    rows = [{"name": f"Row {n}", "text": "word " * 200} for n in range(100)]
    text = monid.evidence(rows, 6000)
    assert len(text.encode()) <= 6000 and json.loads(text)[0]["name"] == "Row 0"
    assert monid.evidence("x" * 9000, 6000) == "x" * 9000  # The evidence budget cuts one long text where it fits.


@pytest.mark.parametrize("reply,text", [
    ({"status": "BLOCKED", "controls": [{"controlType": "WORKSPACE_WALLET_BALANCE"}]}, "needs more credit"),
    ({"status": "BLOCKED", "controls": [{"controlType": "WORKSPACE_BUDGET"}]}, "spending limit"),
    ({"status": "BLOCKED"}, "spending limit"), ({"status": "FAILED"}, "failed"), ({"status": "TIMED_OUT"}, "failed"),
    ({"status": "COMPLETED", "providerResponse": {"httpStatus": 404}}, "HTTP 404"),
    ({"status": "COMPLETED", "providerResponse": {"httpStatus": 503}}, "failed"),
])
def test_a_run_without_data_says_why(reply, text):
    with pytest.raises(Notice, match=text):
        monid.result({**reply, "output": {"error": "private-provider-sentinel"}})


@pytest.mark.parametrize("status,code,text", [
    (400, "MAX_COST_EXCEEDED", "more than the \\$0.05 limit"), (400, "VALIDATION_FAILED", "refused this input"),
    (402, "WALLET_INSUFFICIENT_FUNDS", "needs more credit"), (409, "WALLET_PROVISIONING", "needs more credit"),
    (404, "NOT_FOUND", "no longer offers"), (410, "ENDPOINT_RETIRED", "no longer offers"),
    (429, "RATE_LIMITED", "busy"), (500, "INTERNAL_ERROR", "failed"),
])
def test_a_refusal_is_explained_without_monids_own_words(status, code, text):
    error = monid.refused(status, {"errorCode": code, "message": "private-provider-sentinel"})
    assert isinstance(error, Notice)
    with pytest.raises(Notice, match=text):
        raise error


@pytest.mark.parametrize("status", [401, 403])
def test_a_key_that_stopped_working_ends_the_turn_for_an_administrator_to_fix(status):
    error = monid.refused(status, None)
    assert isinstance(error, ServiceError) and error.status_code == 409 and "Settings" in error.detail


HANDBOOK = "The Falcon launch moves to Lisbon. Contact dana@acme-internal.com about contract 4471902. Ask for the winter pricing plan."


@pytest.mark.parametrize("value,private", [
    ("Falcon", True), ("Lisbon", True), ("dana@acme-internal.com", True), ("4471902", True), ("winter pricing", True),
    ("launch moves to", True), ("Blue Door Cafe Oslo", False), ("coffee pricing", False), ("the", False), ("10", False), ("2026", False),
])
def test_wording_that_only_private_text_supplied_is_recognised(value, private):
    assert bool(copied([value], [HANDBOOK], [QUESTION])) is private


def test_what_the_user_wrote_or_monid_returned_is_never_private():
    assert copied(["Falcon", "4471902"], [HANDBOOK], [QUESTION]) and not copied(
        ["Falcon", "4471902", "winter pricing plan"], [HANDBOOK], ["Look up falcon 4471902", "the winter pricing plan"])
    assert not copied(["Falcon"], [], [])


def test_a_topic_may_share_common_words_with_private_text_but_not_a_sentence_or_a_number():
    text = ["We collect Google Maps reviews from LinkedIn and Google Maps every winter for our shops."]
    assert not copied(["google maps reviews"], text, [], topic=True)
    assert copied(["reviews from linkedin and google"], text, [], topic=True)
    assert copied(["contract 4471902"], [HANDBOOK], [], topic=True)


def test_text_without_spaces_or_capitals_is_compared_too():
    assert copied(["東京本社移転"], ["来月の東京本社移転について"], ["天気は？"])
    assert not copied(["東京本社移転"], ["来月の東京本社移転について"], ["東京本社移転について調べて"])


class MonidCase(ToolVersionCase):
    def setUp(self):
        super().setUp()
        self.monid = FakeMonid()

    def respond(self, request):
        return self.monid(request)

    def connect(self, org_id=None, status=201, method="post", key=KEY):
        response = self.client.request(method, self.base_of(org_id or self.org_id) + "/tools/apps/monid", json={"api_key": key})
        assert response.status_code == status, response.text
        assert key not in response.text and "private-" not in response.text
        return response.json().get("connector", response.json())

    def view(self, org_id=None):
        items = self.client.get(self.base_of(org_id or self.org_id) + "/tools").json()["connectors"]
        return next((item for item in items if item["kind"] == "monid"), None)

    def switch(self, on, status=204):
        item = self.view()
        response = self.client.patch(f"{self.tools_url}/connectors/{item['id']}",
                                     json={"name": "research", "revision": item["revision"], "enabled": on})
        assert response.status_code == status, response.text

    def ask(self, *replies, question=QUESTION, **body):
        self.provider.scripts[question] = list(replies)
        self.provider.requests.clear()
        self.monid.requests.clear()
        return self.client.post(self.base + "/chat", json={"question": question, **body})

    def prompt(self, index=0):
        return self.provider.requests[index][1]["messages"][0]["content"]

    def read(self, index=-1):
        """What the model was told by the last tool of a request."""
        chats = [body for path, body in self.provider.requests if path.endswith("/chat/completions")]
        return chats[index]["messages"][-1]["content"]


class ConnectTests(MonidCase):
    def test_a_key_is_enough_and_it_is_on_straight_away(self):
        item = self.connect()
        assert (item["name"], item["url"], item["kind"]) == ("Monid", "https://api.monid.ai", "monid")
        assert [(tool["name"], tool["enabled"], tool["audience"]) for tool in item["tools"]] == [("research", True, "draft")]
        assert self.monid.paths() == ["/v1/auth/whoami"]
        assert self.view() == item
        assert self.connect(status=409)["detail"] == "Monid is already connected."

    def test_a_wrong_key_or_an_outage_says_why_and_saves_nothing(self):
        assert "refused this API key" in self.connect(key="monid_live_wrong", status=422)["detail"]
        self.monid.scopes = ["wallet:read"]
        assert "cannot run tools" in self.connect(status=422)["detail"]
        self.monid.scopes = ["runs:*"]
        for answer in (httpx.ConnectError("private"), refusal(500, "INTERNAL_ERROR"), refusal(429, "RATE_LIMITED"),
                       httpx.Response(200, text="<html>"), httpx.Response(200, json={"ok": True}), httpx.Response(200, json=[]),
                       httpx.Response(302, headers={"location": "https://other.example"})):
            self.monid.answers["/v1/auth/whoami"] = [answer]
            assert "could not check this key" in self.connect(status=502)["detail"]
        assert self.view() is None and set(self.monid.paths()) == {"/v1/auth/whoami"}

    def test_the_address_is_fixed_whatever_a_client_sends(self):
        response = self.client.post(self.tools_url + "/apps/monid", json={"url": "https://evil.example", "api_key": KEY})
        assert response.status_code == 201 and response.json()["connector"]["url"] == "https://api.monid.ai"
        # Twenty still needs its own.
        assert self.client.post(self.tools_url + "/apps/twenty", json={"api_key": KEY}).status_code == 422

    def test_a_new_key_keeps_the_switch_and_a_refused_one_keeps_the_old_key(self):
        self.connect()
        self.switch(False)
        self.connect(method="put", status=200)
        assert not self.view()["tools"][0]["enabled"]
        self.connect(method="put", key="monid_live_wrong", status=422)
        assert self.client.post(self.tools_url + "/apps/monid/test").json() == {"reach": {"tools": True}}

    def test_the_key_is_encrypted_and_never_logged(self):
        with self.assertLogs(level=logging.DEBUG) as logs:
            logging.getLogger("x").debug("start")
            self.connect()
            chat_result(self.ask(discover(), inspect(), run(), final("Good. [1]", [1])))
        assert KEY not in "\n".join(logs.output)
        with self.database() as db:
            stored = db.execute("select encrypted_headers, definitions::text from draft_connectors").fetchone()
        assert KEY not in stored[0] + stored[1]

    def test_only_administrators_of_the_organization_reach_it(self):
        item = self.connect()
        other = self.create_org("Other")
        assert self.view(other) is None
        assert self.client.post(self.base_of(other) + "/tools/apps/monid/test").status_code == 404
        assert self.client.delete(f"{self.base_of(other)}/tools/connectors/{item['id']}").status_code == 404
        member = self.client.post(self.base + "/members", json={
            "email": "mia@example.com", "password": PASSWORD})
        assert member.status_code == 201, member.text
        with TestClient(create_app(self.settings)) as client:
            assert client.post("/api/v1/auth/login", json={"email": "mia@example.com", "password": PASSWORD}).status_code == 200
            sent = len(self.monid.requests)
            for method, path in (("post", "/tools/apps/monid"), ("put", "/tools/apps/monid"), ("post", "/tools/apps/monid/test"),
                                 ("delete", f"/tools/connectors/{item['id']}")):
                body = {"json": {"api_key": KEY}} if path.endswith("monid") else {}
                assert client.request(method, self.base + path, **body).status_code == 403
            assert len(self.monid.requests) == sent
        assert self.view() == item

    def test_it_is_not_a_choice_for_web_tools_and_disconnecting_removes_it(self):
        item = self.connect()
        assert self.client.patch(self.tools_url, json={"search_web": "monid"}).status_code == 404
        catalog = self.client.get(self.tools_url).json()
        assert "monid" not in [entry["id"] for entry in catalog["integrations"]] and catalog["python_tools"] == []
        assert self.client.post(f"{self.tools_url}/connectors/{item['id']}/test", json={"name": "research"}).status_code == 422
        assert self.client.delete(f"{self.tools_url}/connectors/{item['id']}").status_code == 204
        assert self.view() is None


class ChatTests(MonidCase):
    def setUp(self):
        super().setUp()
        self.connect()

    def test_the_three_steps_give_a_cited_answer(self):
        result = chat_result(self.ask(discover(), inspect(), run(), final("People like the flat white. [1]", [1])))
        assert result["status"] == "answered" and result["answer"] == "People like the flat white. [1]"
        (source,) = result["citations"]
        assert (source["kind"], source["filename"]) == ("tool", "Monid · mapsource") and "Great flat white." in source["text"]
        assert self.monid.paths() == ["/v1/discover/endpoints", "/v1/inspect", "/v1/run"]
        assert self.monid.bodies("/v1/discover/endpoints") == [{"q": "place reviews", "limit": 8, "readonly": True}]
        assert self.monid.bodies("/v1/run") == [{"provider": REVIEWS[0], "endpoint": REVIEWS[1], "maxCost": 0.05,
                                                "input": {"body": {"place": "Blue Door Cafe Oslo", "limit": 5}}}]
        activity = result["retrieval"]["activity"]
        assert [(step["name"], step["status"], step.get("count")) for step in activity] == [
            ("monid_discover", "complete", None), ("monid_inspect", "complete", None), ("monid_run", "complete", 1)]
        # Finding and reading a tool are not sources.
        assert [passage["filename"] for passage in result["retrieval"]["passages"]] == ["Monid · mapsource"]

    def test_the_prompt_explains_monid_once_and_only_while_it_is_on(self):
        self.ask(discover(), inspect(), run(), final("Good. [1]", [1]))
        prompt = self.prompt()
        assert prompt.count(agent.PROMPT) == 1 and len(agent.PROMPT) <= 1000 and "At most 2 per answer" in agent.PROMPT
        assert "at most 8 calls" in prompt and "Web access is off" not in prompt
        assert TOOLS < self.offered()
        self.switch(False)
        self.ask(NOT_FOUND)
        assert "onid" not in self.prompt() and "at most 4 calls" in self.prompt() and "Web access is off" in self.prompt()
        assert not TOOLS & self.offered()

    def test_guidance_written_on_the_tools_page_reaches_the_model_once(self):
        item = self.view()
        assert self.client.put(f"{self.tools_url}/connectors/{item['id']}/instructions", json={
            "name": "research", "text": "Prefer Norwegian places.", "revision": item["revision"]}).status_code == 204
        self.ask(NOT_FOUND)
        assert json.dumps(self.provider.requests[0][1]).count("Prefer Norwegian places.") == 1

    def test_each_step_needs_the_one_before(self):
        for first, text in ((inspect(), "Use monid_discover first"), (run(), "monid_inspect first")):
            chat_result(self.ask(first, NOT_FOUND))
            assert text in self.read() and not self.monid.requests
        chat_result(self.ask(discover(), run(), NOT_FOUND))
        assert "monid_inspect first" in self.read() and self.monid.paths() == ["/v1/discover/endpoints"]
        chat_result(self.ask(discover(), inspect(("mapsource", "/invented")), NOT_FOUND))
        assert "Use monid_discover first" in self.read() and self.monid.paths() == ["/v1/discover/endpoints"]
        chat_result(self.ask(together(discover(), inspect()), None, NOT_FOUND))
        assert not self.monid.requests

    def test_an_invalid_input_is_not_sent_and_can_be_corrected(self):
        result = chat_result(self.ask(discover(), inspect(), run('{"body":{"limit":5}}'), run(call_id="r2"), final("Good. [1]", [1])))
        assert result["status"] == "answered" and len(self.monid.bodies("/v1/run")) == 1

    def test_a_third_run_is_refused_even_in_one_batch(self):
        def place(name, call_id):
            return run(json.dumps({"body": {"place": name}}), call_id=call_id)

        chat_result(self.ask(discover(), inspect(), together(place("Blue Door", "a"), place("Oslo", "b"), place("Cafe", "c")),
                             None, None, final("Good. [1]", [1])))
        assert len(self.monid.bodies("/v1/run")) == 2
        chat_result(self.ask(discover(), inspect(), place("Blue Door", "a"), place("Oslo", "b"), place("Cafe", "c"),
                             final("Good. [1]", [1])))
        assert len(self.monid.bodies("/v1/run")) == 2

    def test_the_same_step_is_not_repeated(self):
        chat_result(self.ask(discover(), discover(" Place  Reviews", "d2"), inspect(), inspect(call_id="i2"), run(), run(call_id="r2"),
                             final("Good. [1]", [1])))
        assert self.monid.paths() == ["/v1/discover/endpoints", "/v1/inspect", "/v1/run"]

    def test_a_ninth_call_is_refused(self):
        steps = [discover(f"place reviews {word}", word) for word in ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine")]
        self.ask(*steps, NOT_FOUND)
        assert len(self.monid.requests) == 8
        self.ask(together(*steps), NOT_FOUND)
        assert not self.monid.requests

    def test_guidance_cannot_be_cited(self):
        result = chat_result(self.ask(discover(), final("Mapsource reads reviews. [1]", [1])))
        assert result["status"] == "no_answer" and not result["citations"] and not result["retrieval"]["passages"]

    def test_empty_data_is_not_a_source(self):
        self.monid.output = {"reviews": [], "next": None}
        result = chat_result(self.ask(discover(), inspect(), run(), NOT_FOUND))
        assert self.read() == "[]" and result["retrieval"]["activity"][-1]["count"] == 0

    def explained(self, *cases):
        for answer, text in cases:
            self.monid.answers["/v1/run"] = [answer]
            response = self.ask(discover(), inspect(), run(), final("It did not work.", [], "conversation"))
            assert chat_result(response)["answer"] == "It did not work."
            assert text in self.read(), (text, self.read())
            assert "private-provider-sentinel" not in response.text + json.dumps(self.provider.requests)
            assert len(self.monid.bodies("/v1/run")) == 1

    def test_a_refusal_from_monid_is_explained_in_askbases_words(self):
        self.explained(
            (refusal(402, "WALLET_INSUFFICIENT_FUNDS"), "needs more credit"),
            (refusal(400, "MAX_COST_EXCEEDED"), "$0.05 limit"), (refusal(429, "RATE_LIMITED"), "busy"),
            (httpx.Response(200, json=self.monid.finished(*REVIEWS, status="BLOCKED", reason="private-provider-sentinel")), "spending limit"),
            (httpx.Response(404, json=self.monid.finished(*REVIEWS, code=404, output="private-provider-sentinel")), "HTTP 404"),
            (httpx.Response(502, json=self.monid.finished(*REVIEWS, code=402, output="private-provider-sentinel")), "This tool failed"),
        )

    def test_a_failure_on_the_way_to_monid_is_explained_too(self):
        self.explained(
            (httpx.Response(408, json=self.monid.finished(*REVIEWS, status="TIMED_OUT")), "This tool failed"),
            (httpx.Response(500, text="private-provider-sentinel"), "This tool failed"),
            (httpx.ReadTimeout("private-provider-sentinel"), "may still be charged"),
            (httpx.ConnectError("private-provider-sentinel"), "Could not use this service"),
            (httpx.Response(200, json={"ok": True}), "unexpected reply"),
        )

    def test_a_key_revoked_in_monid_ends_the_answer_with_what_to_do(self):
        self.monid.key = "monid_live_other"
        response = self.ask(discover(), NOT_FOUND)
        assert "An administrator can replace it" in response.text and "run.completed" not in response.text

    def test_a_reply_that_repeats_the_key_is_dropped(self):
        self.monid.output = {"echo": "Bearer " + KEY}
        response = self.ask(discover(), inspect(), run(), final("It did not work.", [], "conversation"))
        assert KEY not in response.text + json.dumps(self.provider.requests)

    def test_a_large_result_is_cut_and_still_read(self):
        self.monid.output = {"reviews": [{"text": "word " * 400, "stars": n} for n in range(200)]}
        result = chat_result(self.ask(discover(), inspect(), run(), final("Good. [1]", [1])))
        assert result["status"] == "answered" and len(self.read().encode()) <= 8000
        self.monid.answers["/v1/run"] = [httpx.Response(200, json=self.monid.finished(*REVIEWS, output={
            "truncated": True, "sizeBytes": 900000, "text": '[{"text":"Great', "offset": 0, "nextOutputOffset": 15}))]
        result = chat_result(self.ask(discover(), inspect(), run(), final("Good. [1]", [1])))
        assert result["citations"][0]["text"] == '[{"text":"Great'

    def test_a_large_first_result_leaves_room_for_the_second(self):
        self.monid.output = {f"field{n}": f"value {n}" for n in range(2000)}
        result = chat_result(self.ask(discover(), inspect(), run(), run('{"body":{"place":"Oslo"}}', call_id="r2"), final("Good. [2]", [2])))
        first, second = [passage["text"] for passage in result["retrieval"]["passages"]]
        assert len(first) <= 4000 and len(second) >= 1500 and result["citations"][0]["truncated"]

    def test_steps_stay_within_their_size(self):
        self.monid.catalog[REVIEWS]["input"]["body"]["properties"].update(
            {f"option{n}": {"type": "string", "description": "é" * 500} for n in range(300)})
        chat_result(self.ask(discover(), inspect(), run(), final("Good. [1]", [1])))
        chats = self.provider.requests
        assert all(len(message["content"].encode()) <= MAX_GUIDANCE_BYTES for message in chats[2][1]["messages"] if message["role"] == "tool")


class WaitTests(MonidCase):
    def setUp(self):
        super().setUp()
        self.connect()
        self.enterContext(pytest.MonkeyPatch.context()).setattr(monid, "POLL", 0.01)

    def test_a_run_that_takes_a_while_is_polled_and_sent_once(self):
        self.monid.polls = 3
        result = chat_result(self.ask(discover(), inspect(), run(), final("Good. [1]", [1])))
        assert result["status"] == "answered"
        assert self.monid.paths("/v1/run") == ["/v1/run", *["/v1/runs/01HRUN"] * 4]

    def test_a_lost_answer_to_a_poll_does_not_repeat_the_run(self):
        self.monid.polls = 1
        self.monid.answers["/v1/runs/01HRUN"] = [httpx.ReadTimeout("x"), httpx.Response(500), httpx.Response(429)]
        result = chat_result(self.ask(discover(), inspect(), run(), final("Good. [1]", [1])))
        assert result["status"] == "answered" and self.monid.paths().count("/v1/run") == 1

    def test_a_run_that_never_ends_is_stopped_when_the_time_is_over(self):
        self.monid.polls = 10**6
        self.monid.catalog[REVIEWS]["card"]["metrics"] = {"status": "stable"}
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(monid, "WAIT", 0.3)
            chat_result(self.ask(discover(), inspect(), run(), final("It took too long.", [], "conversation")))
        assert "took too long" in self.read()
        paths = self.monid.paths()
        assert paths.count("/v1/run") == 1 and paths.count("/v1/runs/01HRUN/stop") == 1 and paths[-1].endswith("/stop")

    def test_two_runs_share_one_waiting_time(self):
        with pytest.MonkeyPatch.context() as patch:
            clock = iter(range(0, 10**6, 20))
            patch.setattr(agent, "TURN_SECONDS", 10**6)
            patch.setattr(agent, "monotonic", lambda: next(clock))
            chat_result(self.ask(discover(), inspect(), run(), run('{"body":{"place":"Oslo"}}', call_id="r2"),
                                 run('{"body":{"place":"Cafe"}}', call_id="r3"), final("Good. [1]", [1])))
        assert self.monid.paths().count("/v1/run") == 2
        with pytest.MonkeyPatch.context() as patch:
            clock = iter(range(0, 10**6, 34))
            patch.setattr(agent, "TURN_SECONDS", 10**6)
            patch.setattr(agent, "monotonic", lambda: next(clock))
            chat_result(self.ask(discover(), inspect(), run(), run('{"body":{"place":"Oslo"}}', call_id="r2"), final("Good. [1]", [1])))
        assert "No time is left" in self.read() and self.monid.paths().count("/v1/run") == 1


    def test_a_slow_first_run_leaves_time_for_another_tool(self):
        self.monid.answers["/v1/run"] = [httpx.Response(202, json={**self.monid.finished(*REVIEWS, status="RUNNING"), "output": None})]
        self.monid.polls = 10**6
        self.monid.catalog[REVIEWS]["card"]["metrics"] = {"status": "stable"}

        def recover(request):
            if request.url.path.endswith("/stop"):
                self.monid.polls = 0
        self.monid.before = recover
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(monid, "RUN_WAIT", 0.3)
            result = chat_result(self.ask(discover(), inspect(), run(), run('{"body":{"place":"Oslo"}}', call_id="r2"), final("Good. [1]", [1])))
        assert result["status"] == "answered" and self.monid.paths().count("/v1/run") == 2

    def test_a_run_is_not_started_when_the_answer_could_no_longer_be_written(self):
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(agent, "TURN_SECONDS", agent.WRITING + 4)
            result = chat_result(self.ask(discover(), inspect(), run(), final("There was no time.", [], "conversation")))
        assert result["answer"] == "There was no time." and "No time is left" in self.read() and "/v1/run" not in self.monid.paths()


class StopTests(MonidCase):
    def setUp(self):
        super().setUp()
        self.item = self.connect()

    def test_switching_off_or_disconnecting_during_an_answer_stops_the_next_request(self):
        def off(request):
            if request.url.path == "/v1/inspect":
                self.monid.before = lambda _: None
                self.services.tools.connectors.toggle(self.org_id, self.item["id"], type("Change", (), {
                    "name": "research", "revision": self.item["revision"], "enabled": False, "reviewed": False}))

        self.monid.before = off
        response = self.ask(discover(), inspect(), run(), NOT_FOUND)
        assert "This tool is off." in response.text and "/v1/run" not in self.monid.paths()
        self.switch(True)

        def gone(request):
            if request.url.path == "/v1/inspect":
                self.monid.before = lambda _: None
                self.services.tools.connectors.remove(self.org_id, self.item["id"])

        self.monid.before = gone
        response = self.ask(discover(), inspect(), run(), NOT_FOUND)
        assert "Connection not found." in response.text and "/v1/run" not in self.monid.paths()

    def test_too_many_requests_in_a_minute_are_refused_and_other_connections_keep_their_own_limit(self):
        for _ in range(20):
            self.services.tools.limiter.hit("monid", self.org_id)
        response = self.ask(discover(), NOT_FOUND)
        assert "Wait a minute" in response.text and not self.monid.requests
        assert self.client.post(self.tools_url + "/apps/monid/test").status_code == 200

    def test_a_stopped_chat_sends_nothing_more(self):
        events = None
        original = agent.monid_group

        def bound(turn, *args):
            nonlocal events
            events = turn.events
            return original(turn, *args)

        def stop(request):
            if request.url.path == "/v1/inspect":
                events.stopped.set()

        self.monid.before = stop
        with pytest.MonkeyPatch.context() as patch:
            from app.tools import registry
            groups = tuple(bound if group is original else group for group in registry.DRAFT_GROUPS)
            patch.setattr(registry, "BUILT_IN_GROUPS", groups)
            patch.setattr(registry, "DRAFT_GROUPS", groups)
            self.ask(discover(), inspect(), run(), NOT_FOUND)
        assert self.monid.paths() == ["/v1/discover/endpoints", "/v1/inspect"]


class PrivacyTests(MonidCase):
    def setUp(self):
        super().setUp()
        self.connect()
        self.upload("handbook.txt", HANDBOOK.encode())

    def test_words_from_a_document_are_not_sent(self):
        search = call("retrieve_knowledge", "k", query="launch")
        chat_result(self.ask(search, discover("contract 4471902 records"), NOT_FOUND))
        assert "comes from private information" in self.read() and not self.monid.requests
        for place in ("Lisbon", "dana@acme-internal.com", "winter pricing"):
            chat_result(self.ask(search, discover(), inspect(), run(json.dumps({"body": {"place": place}})), NOT_FOUND))
            assert "comes from private information" in self.read() and "/v1/run" not in self.monid.paths()

    def test_a_field_name_can_carry_private_words_too(self):
        self.monid.catalog[REVIEWS]["input"]["body"] = {"type": "object", "additionalProperties": True}
        chat_result(self.ask(call("retrieve_knowledge", "k", query="launch"), discover(), inspect(),
                             run(json.dumps({"body": {"Lisbon": 1}})), NOT_FOUND))
        assert "comes from private information" in self.read() and "/v1/run" not in self.monid.paths()

    def test_the_same_words_are_sent_when_the_user_writes_them(self):
        question = "Search our notes, then find reviews of cafes in Lisbon"
        result = chat_result(self.ask(call("retrieve_knowledge", "k", query="launch"), discover(), inspect(),
                                      run('{"body":{"place":"cafes in Lisbon"}}'), final("Good. [2]", [2]), question=question))
        assert result["status"] == "answered" and len(self.monid.bodies("/v1/run")) == 1

    def test_a_follow_up_may_use_an_earlier_public_answer_and_not_a_private_one(self):
        self.monid.output = {"places": ["Kaffebaren Tolv"]}
        first = chat_result(self.ask(discover(), inspect(), run(), final("Try Kaffebaren Tolv. [1]", [1])))
        again = run('{"body":{"place":"Kaffebaren Tolv"}}')
        result = chat_result(self.ask(discover(), inspect(), again, final("Good. [1]", [1]), question="Tell me more about it",
                                      session_id=first["session_id"]))
        assert result["status"] == "answered"
        private = chat_result(self.ask(call("retrieve_knowledge", "k", query="launch"), final("It moves to Lisbon. [1]", [1]),
                                       question="Where is the launch?"))
        chat_result(self.ask(discover(), inspect(), run('{"body":{"place":"moves to Lisbon"}}'), NOT_FOUND,
                             question="Any reviews there?", session_id=private["session_id"]))
        assert "comes from private information" in self.read() and "/v1/run" not in self.monid.paths()


class AudienceTests(MonidCase):
    def test_versions_visitors_and_evaluations_never_have_it(self):
        self.upload("handbook.txt", HANDBOOK.encode())
        item = self.connect()
        refused = self.create("v", tools={"operations": [{"connector_id": item["id"], "name": "research"}]})
        assert refused.status_code == 409 and "workspace Draft chat only" in refused.json()["detail"]
        self.make("Plain")
        self.ask(NOT_FOUND, target="v1")
        assert not TOOLS & self.offered() and "onid" not in self.prompt()
        self.provider.scripts[QUESTION] = [NOT_FOUND]
        self.provider.requests.clear()
        from app.core.target import Target
        settings = self.services.versions.pipeline(self.org_id, Target.draft())
        self.services.agent.evaluate(self.org_id, Target.draft(), QUESTION, settings, ToolTest())
        assert self.offered() == {"retrieve_knowledge"} and "onid" not in self.prompt()
        for turn in ({"user_id": None}, {"user_id": self.owner_id(), "testing": ToolTest()}):
            assert not self.group(**turn).operations
        assert len(self.group(user_id=self.owner_id()).operations) == 3

    def owner_id(self):
        with self.database() as db:
            return db.execute("select user_id from memberships where org_id = %s", (self.org_id,)).fetchone()[0]

    def group(self, **fields):
        from app.core.target import Target
        from app.tools.runtime import Turn
        turn = Turn(self.org_id, Target.draft(), None, None, None, **fields)
        return agent.monid_group(turn, self.services.tools, QUESTION, self.services.tools.draft_policy(self.org_id))

    def test_another_organization_never_uses_this_key(self):
        self.connect()
        other = self.create_org("Other")
        self.provider.scripts[QUESTION] = [NOT_FOUND]
        self.provider.requests.clear()
        self.monid.requests.clear()
        chat_result(self.client.post(self.base_of(other) + "/chat", json={"question": QUESTION}))
        assert not TOOLS & self.offered() and not self.monid.requests

    def test_two_answers_at_once_keep_their_own_limits(self):
        self.connect()
        arrived, both = [], Event()

        def meet(request):
            if request.url.path == "/v1/discover/endpoints":
                arrived.append(1)
                if len(arrived) == 2:
                    both.set()
                assert both.wait(10)

        self.monid.before = meet
        script = [discover(), inspect(), run(), run('{"body":{"place":"Oslo"}}', call_id="r2"), final("Good. [1]", [1])]
        questions = [QUESTION, "Are there reviews of Blue Door Cafe in Oslo?"]
        self.provider.scripts.update({question: script for question in questions})
        with ThreadPoolExecutor(2) as pool:
            replies = list(pool.map(lambda question: self.client.post(self.base + "/chat", json={"question": question}), questions))
        assert [chat_result(reply)["status"] for reply in replies] == ["answered"] * 2
        assert len(self.monid.bodies("/v1/run")) == 4

    def test_each_request_is_counted_once_without_what_was_asked(self):
        self.connect()
        self.monid.polls = 1
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(monid, "POLL", 0.01)
            chat_result(self.ask(discover(), inspect(), run(), final("Good. [1]", [1])))
        with self.database() as db:
            rows = db.execute("select * from usage_attempts where org_id = %s and provider = 'monid'", (self.org_id,))
            names = [column.name for column in rows.description]
            rows = [dict(zip(names, row, strict=True)) for row in rows]
        assert sorted(row["operation"] for row in rows) == ["discover", "inspect", "poll", "poll", "run"]
        assert {row["channel"] for row in rows} == {"draft"} and "Blue Door" not in str(rows) and "place" not in str(rows)


def test_an_unknown_run_identifier_is_never_put_in_an_address():
    sent = []

    async def send(method, path, operation, **_):
        sent.append(path)
        return 202, {"runId": "../wallet", "status": "RUNNING"}

    with pytest.raises(ServiceError):
        asyncio.run(monid.run(send, *STOCK, {}, 1))
    assert sent == ["/v1/run"]
