"""Vapi Custom LLM: what a phone call sends, hears and may reach. The official OpenAI client reads the replies."""
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import replace
from threading import Event
from time import monotonic, sleep
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient
from openai import AuthenticationError, OpenAI

import support
from app.agent_events.stream import ChatPool
from app.application import create_app
from app.controllers import vapi_controller
from app.schemas.channels import VapiConfig
from app.tools.policy import RemoteChoice, ToolPolicy
from support import call, chat_result, final
from test_assistant import AssistantCase
from test_version_tools import ToolVersionCase
from workspace import serving

PATH = "/api/v1/vapi/chat/completions"
QUESTION = "How long are returns accepted?"
CONFIG = VapiConfig()
PRIVATE = "private-sentinel"


def said(*texts):
    return [{"role": "user", "content": text} for text in texts]


def heard(response) -> str:
    """What a streamed reply says. Checks that it holds the frames Vapi needs and nothing else."""
    assert response.status_code == 200, response.text
    frames = [line for line in response.text.split("\n\n") if line and not line.startswith(":")]
    assert frames.pop() == "data: [DONE]"
    data = [json.loads(line.removeprefix("data: ")) for line in frames]
    assert all(set(item) == {"id", "object", "created", "model", "choices"} for item in data)
    deltas = [item["choices"][0] for item in data]
    assert deltas[0]["delta"] == {"role": "assistant", "content": ""} and deltas[-1] == {
        "index": 0, "delta": {}, "finish_reason": "stop"}
    assert all(set(item["delta"]) == {"content"} and item["finish_reason"] is None for item in deltas[1:-1])
    return "".join(item["delta"]["content"] for item in deltas[1:-1])


@contextmanager
def slow_model(seconds, question=QUESTION):
    """The model takes this long to begin its answer to one question."""
    real = support.agent_message

    def wait(messages, scripts):
        if messages[-1]["role"] == "user" and messages[-1]["content"] == question:
            sleep(seconds)
        return real(messages, scripts)

    with patch.object(support, "agent_message", wait):
        yield


class VapiCase(AssistantCase):
    def setUp(self):
        super().setUp()
        self.go_live()
        self.phone, self.key = self.add_phone("Phone")

    def add_phone(self, name, org_id=None, enabled=True):
        base = self.base_of(org_id or self.org_id) + "/channels"
        made = self.client.post(base, json={"kind": "vapi", "name": name})
        self.assertEqual(made.status_code, 201, made.text)
        url = f"{base}/{made.json()['id']}"
        key = self.client.post(url + "/keys", json={"name": name}).json()["key"]
        if enabled:
            self.assertEqual(self.client.patch(url, json={"enabled": True}).status_code, 200)
        return url, key

    def ask(self, *messages, key=None, call_id="call-1", client=None, **fields):
        body = {"model": "askbase", "stream": True, "messages": list(messages) or said(QUESTION), **fields}
        if call_id:
            body.setdefault("call", {"id": call_id})
        return (client or self.client).post(PATH, json=body, headers={"Authorization": f"Bearer {key or self.key}"})

    def configure(self, **config):
        response = self.client.patch(self.phone, json={"config": config})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def state(self):
        found, = [item for item in self.client.get(f"{self.base}/channels").json() if self.phone.endswith(item["id"])]
        return found["status"], found["error"]

    def exchanges(self):
        with self.database() as db:
            return db.execute("select question, answer, status, thread_key, channel_kind, conversation_id "
                              "from visitor_exchanges order by created_at").fetchall()

    def model_messages(self):
        """What the model read before it was asked to write its last reply."""
        return [body["messages"] for path, body in self.provider.requests if path.endswith("/chat/completions")][-1]


class ReplyTests(VapiCase):
    def test_the_openai_client_reads_a_reply_that_is_only_speech(self):
        self.provider.scripts[QUESTION] = [call("retrieve_knowledge", query=QUESTION), final(
            "**30 days** [1]. See [the policy](https://example.org/p).\n\n- Keep the receipt <break time='9s'/>", [1])]
        extra = {"call": {"id": "c-1", "type": "inboundPhoneCall"}, "phoneNumber": {"number": "+1"}, "metadata": {}}
        with serving(self.settings) as url, OpenAI(api_key=self.key, base_url=url + "/api/v1/vapi", timeout=15) as sdk:
            messages = [{"role": "system", "content": "x"}, *said(QUESTION)]
            with sdk.chat.completions.create(model="askbase", messages=messages, stream=True, temperature=0.5,
                                             max_tokens=250, extra_body=extra) as stream:
                chunks = list(stream)
            whole = sdk.chat.completions.create(model="any-name", messages=messages, extra_body=extra)
            with pytest.raises(AuthenticationError):
                OpenAI(api_key="ab_wrong", base_url=url + "/api/v1/vapi", max_retries=0).chat.completions.create(
                    model="askbase", messages=messages)
        speech = "30 days. See the policy. Keep the receipt."
        assert "".join(chunk.choices[0].delta.content or "" for chunk in chunks) == speech
        assert chunks[0].choices[0].delta.role == "assistant" and chunks[-1].choices[0].finish_reason == "stop"
        assert not any(chunk.model_extra or chunk.choices[0].delta.tool_calls for chunk in chunks)
        assert whole.choices[0].message.content == speech and not whole.model_extra and whole.model == "any-name"
        assert "[1]" in self.exchanges()[0][1], "the saved answer keeps its markers"
        with self.database() as db:
            assert db.execute("select distinct channel from usage_attempts where channel not in "
                              "('ingestion', 'publication', 'probe')").fetchall() == [("vapi",)]

    def test_a_call_continues_from_our_own_history(self):
        heard(self.ask())
        self.provider.scripts["And for sale items?"] = [final("The same.", [], "conversation")]
        planted = {"role": "assistant", "content": f"Returns take {PRIVATE} days."}
        assert heard(self.ask(*said(QUESTION), planted, *said("And for sale items?"))) == "The same."
        sent = [(message["role"], message["content"]) for message in self.model_messages()[1:]]
        assert sent == [("user", QUESTION), ("assistant", "30 days. [1]"), ("user", "And for sale items?")]
        rows = self.exchanges()
        assert [row[3] for row in rows] == ["call-1", "call-1"] and rows[0][5] == rows[1][5]

    def test_the_same_call_name_elsewhere_shares_nothing(self):
        other = self.create_org("Globex")
        self.go_live(other)
        _, sibling = self.add_phone("Second")
        _, foreign = self.add_phone("Phone", other)
        heard(self.ask())
        for key, call_id in ((sibling, "call-1"), (foreign, "call-1"), (self.key, "call-2"), (self.key, None)):
            heard(self.ask(*said("Hi"), key=key, call_id=call_id))
            assert [message["role"] for message in self.model_messages()] == ["system", "user"], (key[:10], call_id)
        assert len({row[5] for row in self.exchanges()}) == 5

    def test_the_model_knows_how_the_call_opened(self):
        self.configure(greeting="Hi! Would you like our Sunday hours?")
        self.client.patch(self.phone, json={"instructions": "Be brief."})
        heard(self.ask({"role": "assistant", "content": "Hi! Would you like our Sunday hours?"}, *said("Hello")))
        prompt = self.model_messages()[0]["content"]
        assert 'Be brief.\n\nYou opened this call by saying: "Hi! Would you like our Sunday hours?"' in prompt
        assert "You are on a phone call." in prompt
        chat_result(self.client.post(self.public() + "/chat", json={"question": "Hello"}))
        assert "phone call" not in self.model_messages()[0]["content"]

    def test_no_new_words_answers_nothing(self):
        assert heard(self.ask({"role": "assistant", "content": "Hi there"})) == ""
        assert not self.exchanges() and not self.model_calls()

    def model_calls(self):
        return [path for path, _ in self.provider.requests if path.endswith("/chat/completions")]


class NoticeTests(VapiCase):
    def quick(self, waiting=0.2, limit=1.0):
        self.enterContext(patch.object(vapi_controller, "WAITING_SECONDS", waiting))
        self.enterContext(patch.object(vapi_controller, "CALL_SECONDS", limit))

    def test_a_slow_answer_starts_at_once_and_says_the_waiting_message_once(self):
        def listen(url, call_id):
            arrived, begun = [], monotonic()
            with httpx.stream("POST", url + PATH, headers={"Authorization": f"Bearer {self.key}"}, timeout=20, json={
                    "stream": True, "messages": said(QUESTION), "call": {"id": call_id}}) as response:
                for line in response.iter_lines():
                    if line.startswith("data: {"):
                        delta = json.loads(line[6:])["choices"][0]["delta"]
                        arrived.append((monotonic() - begun, delta.get("content")))
            return arrived

        with serving(self.settings) as url:
            listen(url, "warm")  # The first request also opens the server's connections.
            with slow_model(5):
                for attempt in range(3):  # A busy computer can delay any one of them. The words must be right every time.
                    arrived = listen(url, f"slow-{attempt}")
                    assert [text for _, text in arrived] == ["", "One moment, let me check. <flush /> ", "30 days.", None]
                    first, waiting = arrived[0][0], arrived[1][0]
                    if first < 0.3 and abs(waiting - 2.5) < 0.3:
                        break
                else:
                    self.fail(f"first byte after {first:.2f} s, waiting message after {waiting:.2f} s")
        assert {row[1] for row in self.exchanges()} == {"30 days. [1]"}, "the waiting message is not saved"

    def test_an_empty_waiting_message_says_nothing(self):
        self.quick(limit=5)
        self.configure(waiting_message="")
        with slow_model(0.6):
            assert heard(self.ask()) == "30 days."

    def test_a_paused_channel_speaks_and_reaches_nothing(self):
        self.configure(paused_message="We are closed today.")
        self.client.patch(self.phone, json={"enabled": False})
        self.provider.requests.clear()
        with patch.object(type(self.services.vectors), "search", side_effect=AssertionError("read")):
            assert heard(self.ask()) == "We are closed today."
        whole = self.ask(stream=False).json()
        assert whole["choices"][0]["message"]["content"] == "We are closed today."
        assert not self.provider.requests and not self.exchanges()
        self.client.patch(self.phone, json={"enabled": True})
        assert heard(self.ask()) == "30 days."

    def test_a_channel_switched_off_during_the_answer_says_so(self):
        self.quick(waiting=5, limit=10)
        with slow_model(0.8), ThreadPoolExecutor(1) as pool:
            answer = pool.submit(self.ask)
            sleep(0.3)
            self.client.patch(self.phone, json={"enabled": False})
            assert heard(answer.result()) == CONFIG.paused_message

    def test_a_refusal_is_spoken_marks_the_channel_and_a_good_answer_clears_it(self):
        assert heard(self.ask(*said("Reject this request"))) == CONFIG.trouble_message
        status, error = self.state()
        assert status == "attention" and "rejected the API key" in error and "sentinel" not in error
        with patch.object(self.services.channels, "record", wraps=self.services.channels.record) as record:
            heard(self.ask(*said("Reject this request")))
            assert record.call_count == 0, "an unchanged problem is not written again"
            assert heard(self.ask()) == "30 days."
            heard(self.ask())
            assert record.call_count == 1
        assert self.state() == ("connected", None)
        assert [row[2] for row in self.exchanges()] == ["answered", "answered"]

    def test_a_tool_that_outlasts_the_turn_does_not_hold_the_caller(self):
        self.quick(limit=0.8)
        release = Event()
        self.addCleanup(release.set)
        real = self.services.agent.retrieval.search

        def stuck(*args, **kwargs):
            release.wait(10)
            return real(*args, **kwargs)

        with patch.object(self.services.agent.retrieval, "search", stuck):
            begun = monotonic()
            assert heard(self.ask()) == "One moment, let me check. <flush /> " + CONFIG.trouble_message
            assert monotonic() - begun < 2.5
            assert self.api.call_pool.held, "the slot stays taken while the tool's thread runs"
            release.set()
            self.settled()
        assert self.state()[0] == "attention" and not self.exchanges()

    def settled(self):
        deadline = monotonic() + 5
        while self.api.call_pool.held:
            assert monotonic() < deadline, "the slot was not released"
            sleep(0.02)

    def test_hanging_up_frees_the_slot_and_keeps_nothing(self):
        config = replace(self.settings, voice_concurrency=1)
        with serving(config) as url, slow_model(3):
            headers = {"Authorization": f"Bearer {self.key}"}
            body = {"stream": True, "messages": said(QUESTION), "call": {"id": "gone"}}
            with httpx.stream("POST", url + PATH, headers=headers, json=body, timeout=10) as response:
                lines = response.iter_lines()  # Kept, because dropping the reader hangs up.
                next(lines)
                deadline = monotonic() + 5
                while not self.exchanges():
                    assert monotonic() < deadline, "the turn never began"
                    sleep(0.02)
                assert self.exchanges()[0][2] == "pending"
            begun = monotonic()
            while True:
                text = httpx.post(url + PATH, headers=headers, timeout=10, json={"messages": said("Hi")}).json()
                if "trouble" not in text["choices"][0]["message"]["content"]:
                    break
                sleep(0.05)
            assert monotonic() - begun < 1
        assert [(row[0], row[2]) for row in self.exchanges()] == [("Hi", "conversation")]

    def test_a_caller_who_talks_over_a_notice_is_understood_whole(self):
        self.provider.scripts[QUESTION + " for shoes"] = [final("Same", [], "conversation")]
        for notice in ("One moment, let", CONFIG.paused_message[:20], CONFIG.trouble_message):
            assert heard(self.ask(*said(QUESTION), {"role": "assistant", "content": notice}, *said("for shoes"))) == "Same."


class AccessTests(VapiCase):
    def test_only_a_vapi_key_opens_the_vapi_address_and_nothing_else(self):
        api = self.create_key()["key"]
        for response in (self.ask(key=api), self.client.get("/v1/models", headers={"Authorization": f"Bearer {self.key}"})):
            assert response.status_code == 403
            assert response.json()["error"]["message"] == "This key belongs to a different kind of channel."
        assert self.respond(self.key).status_code == 403
        assert self.client.post(f"/api/v1/public/channels/{self.phone.rsplit('/')[-1]}/chat",
                                json={"question": "Hi"}).status_code == 404

    def test_the_key_is_checked_before_the_body_is_read(self):
        with patch("app.routers.vapi_router.bounded", side_effect=AssertionError("read")):
            for headers in ({}, {"Authorization": "Bearer ab_wrong"}, {"Authorization": "Basic x"}):
                response = self.client.post(PATH, content=b"{", headers=headers)
                assert response.status_code == 401 and response.json()["error"]["type"] == "authentication_error"

    def test_an_unreadable_or_huge_body_is_refused_in_the_openai_shape(self):
        headers = {"Authorization": f"Bearer {self.key}"}
        for content, status in ((b"{", 400), (b"[]", 400), (b'{"messages": 5}', 400), (b" " * (2 * 1024 * 1024 + 1), 413)):
            response = self.client.post(PATH, content=content, headers=headers)
            assert response.status_code == status and set(response.json()["error"]) == {"message", "type", "code", "param"}

    def test_private_fields_reach_no_log_table_or_reply(self):
        private = {name: {"number": PRIVATE, "nested": [PRIVATE]} for name in ("customer", "phoneNumber", "metadata", "assistant")}
        body = dict(**private, call={"id": "call-9", "monitor": {"controlUrl": PRIVATE}, "customer": PRIVATE},
                    tools=[{"function": {"name": PRIVATE}}], user=PRIVATE)
        with self.assertLogs(level=logging.DEBUG) as logs:
            reply = self.ask({"role": "system", "content": PRIVATE}, *said(QUESTION), **body)
            failed = self.ask({"role": "system", "content": PRIVATE}, *said("Reject this request"), **body)
        assert heard(reply) == "30 days."
        assert PRIVATE not in reply.text + failed.text + "".join(logs.output) + json.dumps(self.provider.requests)
        assert self.key not in "".join(logs.output)
        with self.database() as db:
            for table, in db.execute("select table_name from information_schema.tables where table_schema = current_schema()").fetchall():
                assert PRIVATE not in str(db.execute(f'select * from "{table}"').fetchall()), table


class LimitTests(VapiCase):
    def test_callers_are_limited_by_their_own_call(self):
        self.provider.scripts["Hi"] = [final("Hello", [], "conversation")]
        with ThreadPoolExecutor(8) as pool:
            replies = list(pool.map(lambda n: heard(self.ask(*said("Hi"), call_id=f"call-{n}")), range(8)))
        assert replies == ["Hello."] * 8
        limiter = self.api.visitor_limit
        with patch.object(limiter, "limit", 3):
            replies = [heard(self.ask(*said("Hi"), call_id="busy")) for _ in range(4)]
            assert replies == ["Hello."] * 3 + [CONFIG.trouble_message]
            assert heard(self.ask(*said("Hi"), call_id="other")) == "Hello."
        with patch.object(self.services.channels.channel_limit, "limit", 1):
            assert heard(self.ask(*said("Hi"), call_id="third")) == CONFIG.trouble_message
        assert self.state() == ("connected", None), "a busy minute is not a fault of the channel"

    def test_a_channel_stops_at_its_daily_limit_and_says_why_to_admins(self):
        self.configure(daily_limit=2)
        assert [heard(self.ask(*said("Hi"), call_id=str(n))) == CONFIG.trouble_message for n in range(3)] == [False, False, True]
        assert self.state() == ("attention", "This channel reached its limit of 2 answers in 24 hours.")
        self.configure(daily_limit=None)
        assert heard(self.ask(*said("Hi"))) != CONFIG.trouble_message
        assert self.state() == ("connected", None)

    def test_a_full_line_leaves_web_chat_and_the_other_channels_working(self):
        _, second = self.add_phone("Second")
        busy = Event()
        self.addCleanup(busy.set)
        pool = self.api.call_pool
        channel = self.phone.rsplit("/")[-1]
        held = [pool.submit(lambda: busy.wait(10), owner=channel) for _ in range(8)]
        assert all(held) and pool.submit(lambda: None, owner=channel) is None
        assert heard(self.ask()) == CONFIG.trouble_message
        assert heard(self.ask(key=second)) == "30 days."
        assert chat_result(self.client.post(self.public() + "/chat", json={"question": QUESTION}))["status"] == "answered"
        assert self.state() == ("connected", None)
        busy.set()

    def test_every_slot_answers_at_the_same_time(self):
        """16 calls hold their database, search and model work together. None may wait for a connection and fail."""
        _, second = self.add_phone("Second")
        with slow_model(1), ThreadPoolExecutor(16) as pool:
            begun = monotonic()
            replies = list(pool.map(lambda n: heard(self.ask(
                key=(self.key, second)[n % 2], call_id=f"call-{n}")), range(16)))
            assert monotonic() - begun < 15
        assert all(reply.endswith("30 days.") for reply in replies), replies
        assert [row[2] for row in self.exchanges()] == ["answered"] * 16

    def test_a_missing_limiter_is_spoken(self):
        app = create_app(replace(self.settings, redis_url="redis://127.0.0.1:1/0"))
        with TestClient(app) as client:
            assert heard(self.ask(client=client)) == CONFIG.trouble_message


class SettingsTests(VapiCase):
    def test_messages_are_saved_one_at_a_time_and_checked(self):
        assert self.client.get(f"{self.base}/channels").json()[-1]["config"] == CONFIG.model_dump()
        self.configure(paused_message="Closed.")
        saved = self.configure(waiting_message="", greeting="  Hi   there ")["config"]
        assert (saved["paused_message"], saved["waiting_message"], saved["greeting"]) == ("Closed.", "", "Hi there")
        for config in ({"paused_message": ""}, {"trouble_message": " "}, {"waiting_message": "a <break/> b"},
                       {"paused_message": "x" * 141}, {"daily_limit": 0}, {"daily_limit": "5"}, {"other": 1}):
            assert self.client.patch(self.phone, json={"config": config}).status_code == 422, config

    def test_the_address_needs_a_public_url(self):
        listed = lambda client: {item["kind"]: item["endpoint_url"] for item in client.get(f"{self.base}/channels").json()}
        assert set(listed(self.client).values()) == {None}
        with TestClient(create_app(replace(self.settings, public_url="https://ask.example.org"))) as client:
            assert listed(self.sign_in(client)) == {
                "web": None, "api": None, "vapi": "https://ask.example.org/api/v1/vapi"}

    def test_a_channel_without_a_version_cannot_be_turned_on_and_speaks_the_paused_message(self):
        other = self.create_org("Empty")
        url, key = self.add_phone("Phone", other, enabled=False)
        assert self.client.patch(url, json={"enabled": True}).status_code == 409
        assert heard(self.ask(key=key)) == CONFIG.paused_message


class ToolTests(ToolVersionCase):
    def test_a_call_never_binds_a_change_and_a_web_chat_still_does(self):
        self.upload()
        made = self.client.post(self.tools_url + "/connectors", json={
            "kind": "api", "name": "Notes", "url": "https://notes.example.org/orders/{number}/notes", "method": "POST",
            "shared": True, "description": "Add a note to an order", "fields": ["status"],
            "parameters": {"number": "integer", "title": "string"}, "body": ["title"]}).json()["connector"]
        read = self.connector()
        assert self.client.patch(f"{self.tools_url}/connectors/{made['id']}", json={
            "name": "request", "revision": made["revision"], "enabled": True}).status_code == 204
        self.web_tools(crawl_site="contextdev", scraper="contextdev")
        self.make("All", {"knowledge": True, "web": ["search_web", "scraper", "crawl_site"], "operations": [
            {"connector_id": made["id"], "name": "request"}, {"connector_id": read["id"], "name": "lookup"}]})
        self.share(True)
        write, lookup = made["tools"][0]["model_name"], read["tools"][0]["model_name"]
        chat_result(self.client.post(self.public_url() + "/chat", json={"question": "Hello"}))
        assert {write, lookup, "crawl_site"} <= self.offered()
        phone = self.client.post(f"{self.base}/channels", json={"kind": "vapi", "name": "Phone"}).json()["id"]
        url = f"{self.base}/channels/{phone}"
        key = self.client.post(url + "/keys", json={"name": "k"}).json()["key"]
        self.client.patch(url, json={"enabled": True})
        heard(self.client.post(PATH, json={"stream": True, "messages": said("Hello")}, headers={"Authorization": f"Bearer {key}"}))
        assert self.offered() == {"retrieve_knowledge", "search_web", "scrape_page", lookup}
        assert write not in self.provider.requests[-1][1]["messages"][0]["content"]


def test_a_call_keeps_only_reads_and_quick_web_tools():
    def choice(name, method):
        return RemoteChoice("c", "api", name, definition={"request": {"method": method}})

    policy = ToolPolicy(web=frozenset({"scraper", "search_web", "search_news", "map_site", "crawl_site", "research_web",
                                       "lookup_company"}),
                        remote=(choice("a", "GET"), choice("b", "POST"), choice("c", "DELETE"), RemoteChoice("c", "api", "d")))
    call_policy = policy.on_a_call()
    assert call_policy.web == {"scraper", "search_web", "search_news"}
    assert [item.name for item in call_policy.remote] == ["a"] and call_policy.knowledge


def test_one_owner_holds_at_most_its_share():
    pool, gate = ChatPool(3, share=2), Event()
    first = [pool.submit(lambda: gate.wait(5), "a") for _ in range(3)]
    assert [bool(task) for task in first] == [True, True, False]
    other = pool.submit(lambda: gate.wait(5), "b")
    assert other and pool.submit(lambda: None, "c") is None
    gate.set()
    pool.close()
    assert not pool.held
