"""Every way AskBase answers makes one trace, and an answer is the same whether Langfuse works, fails or is absent."""
import asyncio
import json
import threading
import time
from dataclasses import replace
from unittest import skipUnless
from unittest.mock import patch

from opentelemetry import trace as otel
from opentelemetry.sdk.trace import TracerProvider

from app.agent_events.wire import Events
from app.core.target import Target
from app.schemas.rag import ChatRequest
from app.services.agent_service import CHANGE_UNCONFIRMED, NO_ANSWER
from gmail_fixture import APP_PASSWORD, BOT, FakeGmail
from langfuse_fixture import SECRET, Traced
from native_fixture import NATIVE_MODELS
from recovery_fixture import QUESTION, final
from support import REDIS_URL, chat_frames, chat_result
from telegram_fixture import TOKEN, FakeTelegram
from test_answer_resume import ResumeCase, dies_at_model_call
from test_evaluations import EvaluationHarness
from test_push_resume import PushCase, PushTests
from test_worker_recovery import BROKER, KilledWorkerCase
from tests.version_names import named

QUESTION_30 = "How long are returns accepted?"


class TracedCase(Traced, ResumeCase):
    def setUp(self):
        super().setUp()
        self.start_langfuse()

    @property
    def user(self):
        return self.query("select id from users")[0][0]

    def conversation(self, answer_id):
        (found,), = self.query("select conversation_id from visitor_exchanges where id = %s", answer_id)
        return found

    def expect(self, channel, version, conversation, outcome="answered", count=1):
        """The traces since the last look: `count` of them, each whole and in this conversation."""
        self.settle()
        steps, roots = list(self.server.spans), self.roots()
        self.assertEqual(len(roots), count)
        for root in roots:
            self.assertEqual(root.name, "AskBase answer")
            self.assertEqual(self.facts(root), {"channel": channel, "version": version, "outcome": outcome})
        self.assertEqual({step.trace for step in steps}, {root.trace for root in roots})
        self.assertEqual({step.attributes["session.id"] for step in steps}, {conversation})
        self.assertEqual({tuple(step.attributes["langfuse.trace.tags"]) for step in steps}, {(channel, version)})
        self.server.spans.clear()
        return steps


class ChannelTraceTests(TracedCase):
    def test_workspace_chat(self):
        self.trace_to()
        first = chat_result(self.client.post(f"{self.base}/chat", json={"question": QUESTION_30}))
        steps = self.expect("workspace", "draft", first["session_id"])
        self.assertIn("retrieve_knowledge", [step.name for step in steps])
        chat_result(self.client.post(f"{self.base}/chat", json={"question": QUESTION_30, "session_id": first["session_id"]}))
        self.expect("workspace", "draft", first["session_id"])
        other = chat_result(self.client.post(f"{self.base}/chat", json={"question": QUESTION_30, "target": "v1"}))
        self.expect("workspace", "v1", other["session_id"])

    def test_web_chat_and_widget(self):
        made = self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).json()
        self.client.patch(f"{self.base}/channels/{made['id']}", json={"enabled": True}).raise_for_status()
        self.trace_to()
        for kind, url in (("hosted", self.public_url()), ("widget", f"/api/v1/public/widgets/{made['id']}")):
            with self.subTest(kind):
                first = chat_result(self.client.post(f"{url}/chat", json={"question": QUESTION_30}))
                self.expect(kind, "v2", self.conversation(first["id"]))
                again = chat_result(self.client.post(f"{url}/chat", json={
                    "question": QUESTION_30, "previous_exchange_id": first["id"]}))
                self.expect(kind, "v2", self.conversation(first["id"]))
                self.assertNotEqual(first["id"], again["id"])

    def test_both_response_apis(self):
        key = {"Authorization": f"Bearer {self.create_key()['key']}"}
        self.trace_to()
        answer = self.client.post("/api/v1/responses", json={"question": QUESTION_30}, headers=key)
        self.expect("response_api", "v2", self.conversation(answer.json()["id"]))
        for stream in (False, True):
            self.client.post("/v1/chat/completions", headers=key, json={
                "model": "askbase", "stream": stream, "messages": [{"role": "user", "content": QUESTION_30}]}).raise_for_status()
            (newest,), = self.query("select conversation_id from visitor_exchanges order by created_at desc limit 1")
            self.expect("response_api", "v2", newest)

    def test_slack(self):
        self.trace_to()
        self.script(self.search(), final("30 days. [1]", [1]))
        delivery_id = self.message()
        self.run_delivery(delivery_id)
        self.assertEqual(self.replies, ["30 days. [1]"])
        self.expect("slack", "v2", self.conversation(delivery_id))


class PushTraceCase(Traced, PushCase):
    def answered(self):
        self.start_langfuse()
        self.trace_to(include_content=True)
        self.script(self.search(), final("30 days. [1]", [1]))
        delivery_id = self.message()
        self.run_delivery(delivery_id)
        self.settle()
        root = self.root()
        (conversation,), = self.query("select conversation_id from visitor_exchanges where id = %s", delivery_id)
        self.assertEqual(root.attributes["session.id"], conversation)
        self.assertEqual(self.facts(root), {"channel": self.kind, "version": "v2", "outcome": "answered"})
        self.assertEqual(root.attributes["langfuse.observation.output"], "30 days. [1]")


class GmailTraceTests(PushTraceCase):
    kind = "gmail"

    def test_one_trace(self):
        self.fake = self.enterContext(FakeGmail())
        self.enterContext(patch.dict(self.services.channels.adapters, {"gmail": self.fake.adapter()}))
        self.enterContext(patch.dict(self.deliveries.adapters, {"gmail": self.services.channels.adapters["gmail"]}))
        self.connect_channel(address=BOT, app_password=APP_PASSWORD)
        self.answered()
        self.assertNotIn(APP_PASSWORD.encode(), self.sent())

    def write(self, name):
        self.fake.deliver(subject="Order 42", body=QUESTION, message_id=f"<{name}@example.com>")


class TelegramTraceTests(PushTraceCase):
    kind = "telegram"

    def test_one_trace(self):
        self.telegram = self.enterContext(FakeTelegram())
        self.enterContext(patch.object(self.services.channels.adapters["telegram"], "api_url", self.telegram.url))
        self.connect_channel(bot_token=TOKEN)
        self.answered()
        self.assertNotIn(TOKEN.encode(), self.sent())

    def write(self, name):
        self.telegram.deliver(QUESTION)


class EvaluationTraceTests(Traced, EvaluationHarness):
    def test_each_question_of_a_run_is_one_trace(self):
        self.start_langfuse()
        self.trace_to()
        dataset = self.generate()["dataset_id"]
        self.approve(dataset)
        run = self.run_dataset(dataset)
        with patch.object(self.service.adapter, "score", return_value={}):
            self.service.process(self.claim())
        self.settle()
        root = self.root()
        self.assertEqual(root.attributes["session.id"], run["run_id"])
        self.assertEqual({k: v for k, v in self.facts(root).items() if k != "outcome"}, {"channel": "evaluation", "version": "draft"})


class OutcomeTests(TracedCase):
    def shown(self, root):
        return root.attributes.get("langfuse.observation.output")

    def test_a_reply_askbase_replaced(self):
        self.trace_to(include_content=True)
        result = chat_result(self.client.post(f"{self.base}/chat", json={"question": "Invalid citation?"}))
        self.assertEqual(result["answer"], NO_ANSWER)
        self.settle()
        self.assertEqual((self.facts(self.root())["outcome"], self.shown(self.root())), ("no_answer", NO_ANSWER))

    def test_an_uncertain_change(self):
        self.trace_to(include_content=True)
        self.notes.statuses = [500]
        self.script(self.add_note(), final("Added.", [1]))
        self.run_delivery(self.message())
        self.assertEqual(self.replies, [CHANGE_UNCONFIRMED])
        self.settle()
        self.assertEqual((self.facts(self.root())["outcome"], self.shown(self.root())),
                         ("change_unconfirmed", CHANGE_UNCONFIRMED))

    def test_a_turn_that_fails_before_the_model_is_called(self):
        self.trace_to()
        self.query("update provider_credentials set encrypted_key = 'broken' where org_id = %s", self.org_id)
        frames = chat_frames(self.client.post(f"{self.base}/chat", json={"question": QUESTION_30}))
        self.assertEqual(frames[-1]["type"], "run.failed")
        self.settle()
        root, = self.server.spans
        self.assertEqual((self.facts(root)["outcome"], root.attributes["langfuse.observation.level"]), ("failed", "ERROR"))

    def test_an_answer_continued_after_a_crash(self):
        self.trace_to(include_content=True)
        self.script(self.read_order(), final("Open. [1]", [1]))
        delivery_id = self.message()
        with dies_at_model_call(2):
            self.crash(delivery_id)
        self.settle()
        self.server.spans.clear()
        self.restart(delivery_id)
        self.assertEqual(self.replies, ["Open. [1]"])
        self.settle()
        self.assertEqual(self.facts(self.root()),
                         {"channel": "slack", "version": "v2", "outcome": "answered", "resumed": True})
        self.assertNotIn(f"{self.org_id}:{delivery_id}".encode(), self.sent(), "the saved thread is not named")

    def test_a_change_an_earlier_attempt_left_unknown(self):
        self.trace_to()
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.message()
        with PushTests.dies_once_the_change_arrived(self):
            self.crash(delivery_id)
        self.settle()
        self.server.spans.clear()
        self.restart(delivery_id)
        self.settle()
        self.assertEqual((self.replies, self.facts(self.root())["outcome"]), ([CHANGE_UNCONFIRMED], "change_unconfirmed"))

    def stop(self, when):
        """A workspace chat stopped by the person who asked."""
        self.trace_to(include_content=True)
        events = Events(lambda _: None, visible=True, public=False)
        original = self.services.agent.run

        async def run(*args):
            if when == "during":
                asyncio.get_running_loop().call_later(0.3, events.cancel)
                slow = patch.object(self.services.agent.retrieval, "search", side_effect=lambda *a, **k: time.sleep(1))
                self.enterContext(slow)
            result = await original(*args)
            events.cancel()
            return result

        with patch.object(self.services.agent, "run", run), self.assertRaises(asyncio.CancelledError):
            self.services.agent.chat(self.org_id, ChatRequest(question=QUESTION_30), Target.draft(), events=events,
                                     user_id=self.user, conversation_id="talk")
        self.settle()
        self.assertEqual(self.facts(self.root())["outcome"], "cancelled")
        for text in (QUESTION_30, "30 days", "Returns are accepted"):
            self.assertNotIn(text.encode(), self.sent())

    def test_a_chat_stopped_while_the_model_works(self):
        self.stop("during")

    def test_a_chat_stopped_after_the_model_finished(self):
        self.stop("after")


class ContentTests(TracedCase):
    def ask(self, provider):
        self.client.patch(self.base + "/settings", json={
            "provider": provider, "api_key": provider + "-fixture", "chat_model": NATIVE_MODELS[provider]}).raise_for_status()
        return chat_result(self.client.post(f"{self.base}/chat", json={"question": "How long?"}))

    def test_native_models_have_a_name_their_tokens_and_no_signature(self):
        self.provider.native_requests, self.provider.mode = [], "ok"
        self.trace_to(include_content=True)
        for provider in NATIVE_MODELS:
            with self.subTest(provider):
                self.server.posts.clear()
                self.server.spans.clear()
                self.assertIn("30 days", self.ask(provider)["answer"])
                self.settle()
                calls = [step.attributes for step in self.server.spans
                         if step.attributes.get("langfuse.observation.type") == "generation"]
                self.assertEqual([call["langfuse.observation.model.name"] for call in calls], [NATIVE_MODELS[provider]] * 2)
                counted = [json.loads(call["langfuse.observation.usage_details"]) for call in calls]
                recorded = self.query("select quantities from usage_attempts where org_id = %s and provider = %s"
                                      " and operation = 'answer'", self.org_id, provider)
                self.assertEqual(len(recorded), 2)
                self.assertEqual([(sum(v for k, v in c.items() if k.startswith("input")),
                                   sum(v for k, v in c.items() if k.startswith("output")), c["input_cache_read"])
                                  for c in counted],
                                 [(q["input_tokens"], q["output_tokens"], q["cached_tokens"]) for q, in recorded])
                self.assertIn(b"30 days", self.sent())
                for private in (b"fixture-signature", b"native_parts", provider.encode() + b"-fixture"):
                    self.assertNotIn(private, self.sent())

    def test_askbase_records_beside_the_words_stay_here(self):
        self.trace_to(include_content=True)
        self.script(self.search(), self.read_order(), final("Open. [1]", [1]))
        delivery_id = self.message()
        self.run_delivery(delivery_id)
        self.settle()
        sent = self.sent()
        self.assertIn(b"Returns are accepted within 30 days.", sent)
        (channel_id, sender), = self.query("select channel_id, sender from visitor_exchanges where id = %s", delivery_id)
        for private in ("conditions", "point_id", "evidence_limit", "artifact", "thread_id", channel_id, "fixture-notes-secret",
                        SECRET, self.org_id):
            self.assertNotIn(private.encode(), sent, private)
        self.assertEqual(sender, "U1")

    def test_an_answer_inside_another_trace_is_still_its_own(self):
        """An installation may run other OpenTelemetry tools in the same process."""
        self.trace_to()
        with TracerProvider().get_tracer("other").start_as_current_span("request") as outer:
            self.services.agent.chat(self.org_id, ChatRequest(question=QUESTION_30), Target.draft(), user_id=self.user)
            self.assertIs(otel.get_current_span(), outer)
        self.settle()
        self.assertNotEqual(self.root().trace, format(outer.get_span_context().trace_id, "032x"))


class SameAnswerTests(TracedCase):
    def observe(self):
        """What the person, the workspace and the usage records see of one answer, without its times and ids."""
        before = self.query("select count(*) from usage_attempts")[0][0]
        started = time.monotonic()
        frames = chat_frames(self.client.post(f"{self.public_url()}/chat", json={"question": QUESTION_30}))
        spent = time.monotonic() - started
        text, meta = frames[-1]["content"]
        saved = self.outcome(meta["data"]["id"])
        usage = self.query("select provider, operation, channel, version, status, quantities"
                           " from usage_attempts order by started_at offset %s", before)
        usage = [(*row, {name: count for name, count in counts.items() if not name.endswith("ms")}) for *row, counts in usage]
        return ([frame["type"] for frame in frames], text["text"], saved, usage), spent

    def test_langfuse_changes_nothing_about_an_answer(self):
        expected, _ = self.observe()
        self.assertIsNone(self.tracing.client, "no connection, no client")
        self.trace_to(enabled=False)
        self.assertEqual(self.observe()[0], expected)
        self.assertIsNone(self.tracing.client)
        self.trace_to(include_content=True)
        self.assertEqual(self.observe()[0], expected)
        self.settle()
        self.assertEqual(len(self.server.posts), 1)
        for name, answer in {"refusing": (401, {}), "failing": (500, {}), "redirecting": (302, {})}.items():
            with self.subTest(name):
                self.server.answer = answer
                self.assertEqual(self.observe()[0], expected)
                self.settle()
                self.assertIsNotNone(self.observability.view(self.org_id).last_error)
        self.server.answer = None
        with self.subTest("silent"):
            self.server.hold = threading.Event()
            self.addCleanup(self.server.hold.set)
            seen, spent = self.observe()
            self.assertEqual(seen, expected)
            self.assertLess(spent, 5)
        self.server.hold.set()
        self.settle()
        with self.subTest("stopped"):
            self.server.shutdown()
            self.server.server_close()
            self.assertEqual(self.observe()[0], expected)
            self.settle(15)
            self.assertEqual(self.observability.view(self.org_id).last_error, "Langfuse could not be reached.")
        with self.subTest("broken here"), patch.object(self.tracing, "start", side_effect=RuntimeError):
            self.assertEqual(self.observe()[0], expected)


del ResumeCase, PushCase, EvaluationHarness


@skipUnless(BROKER and BROKER != REDIS_URL, "Set a separate TEST_WORKER_REDIS_URL for the worker process")
class KilledWorkerTraceTests(Traced, KilledWorkerCase):
    def test_the_worker_that_finishes_a_killed_ones_answer_sends_its_only_trace(self):
        self.start_langfuse()
        self.settings = replace(self.settings, langfuse_origins=frozenset({self.server.url}))
        self.trace_to()
        self.script(self.add_note(), final("Added. [1]", [1]))
        delivery_id = self.message()
        self.model_resume.clear()
        self.hold_at = 2
        self.killed_while(self.model_asked, delivery_id)
        self.assertEqual(self.server.posts, [])
        self.start()
        self.assertEqual(self.settled(delivery_id), (("sent", 2), ["Added. [1]"]))
        self.assertEqual(len(self.writes()), 1)
        until = time.monotonic() + 10
        while not self.roots() and time.monotonic() < until:
            time.sleep(0.05)
        self.assertEqual(self.facts(self.root()),
                         {"channel": "slack", "version": "v2", "outcome": "answered", "resumed": True})
