"""What a trace contains, whose project it goes to, and that Langfuse can neither fail nor slow an answer."""
import asyncio
import json
import logging
import os
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import httpx
from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from app.core.errors import ServiceError
from app.schemas.observability import LangfuseInput
from app.services import answer_tracing
from tests.langfuse_fixture import PUBLIC, SECRET, Traced, langfuse
from tests.support import AppTestCase

# Every place private text can enter an answer. None may leave while content is off.
PLANTED = "PRIVATE"
FACTS = {"langfuse.observation.metadata." + name for name in ("outcome", "error", "channel", "version")}


class Scripted(GenericFakeChatModel):
    def bind_tools(self, tools, **kwargs):
        return self


def usage(count):
    return dict(input_tokens=count, output_tokens=2, total_tokens=count + 2)


class AnswerTracingTests(Traced, AppTestCase):
    def setUp(self):
        super().setUp()
        self.start_langfuse()

    def switch(self, **changes):
        self.observability.save(self.org_id, "user", LangfuseInput(base_url=self.server.url, public_key=PUBLIC, **changes))

    def turn(self, org_id=None, *, fail=False, hang=False, early=False, word=PLANTED):
        """An answer with one tool call, driven through the real agent."""
        started = threading.Event()

        @tool(description=f"{word}-description")
        async def lookup(q: str) -> str:
            if fail:
                raise RuntimeError(f"{word}-tool-error")
            return f"{word}-result"

        @tool(description="Waits")
        async def wait(q: str) -> str:
            started.set()
            await asyncio.sleep(30)

        async def run(trace):
            calls = [dict(name="lookup", args={"q": f"{word}-argument"}, id="1")]
            replies = [AIMessage("", tool_calls=calls, usage_metadata=usage(10))]
            if hang:
                replies.append(AIMessage("", tool_calls=[dict(name="wait", args={"q": f"{word}-argument"}, id="2")]))
            agent = create_agent(Scripted(messages=iter([*replies, AIMessage(f"{word}-raw", usage_metadata=usage(20))])),
                                 tools=[lookup, wait], system_prompt=f"{word}-prompt")
            question = {"messages": [{"role": "user", "content": f"{word}-question"}]}
            task = asyncio.ensure_future(agent.ainvoke(question, config={"callbacks": trace.callbacks()}))
            if hang:
                await asyncio.to_thread(started.wait, 10)
                task.cancel()
            await task

        with self.tracing.answer(org_id or self.org_id, channel="hosted", version=3, conversation=f"talk-{word}") as trace:
            if early:
                raise ServiceError(503, "Ask an admin to add the key.")
            asyncio.run(run(trace))
            trace.finish("answered", f"{word}-question", f"{word}-reply")
            return trace

    def view(self, org_id=None):
        return self.observability.view(org_id or self.org_id)

    def test_without_content_only_the_structure_leaves(self):
        os.environ.update(LANGFUSE_DEBUG="true", LANGFUSE_TRACING_ENABLED="false", LANGFUSE_HOST="http://planted.invalid",
                          OTEL_RESOURCE_ATTRIBUTES="planted=PRIVATE-variable", OTEL_SERVICE_NAME="PRIVATE-service")
        self.addCleanup(lambda: [os.environ.pop(name, None) for name in ("OTEL_RESOURCE_ATTRIBUTES", "OTEL_SERVICE_NAME")])
        self.trace_to()
        with self.assertLogs(level="DEBUG") as logs:
            logging.getLogger("test").debug("at least one line")
            self.turn()
            with self.assertRaises(RuntimeError):
                self.turn(fail=True)
            with self.assertRaises(asyncio.CancelledError):
                self.turn(hang=True)
            with self.assertRaises(ServiceError):
                self.turn(early=True)
            self.settle()
        sent = b"".join(body for *_, body in self.server.posts)
        for step in self.server.spans:
            self.assertEqual((step.status, step.events), ("", 0))
            self.assertLessEqual(step.attributes.keys(), answer_tracing.ALLOWED | FACTS)
            self.assertEqual(step.resource.keys(), {"service.name", "service.version"})
        for private in ("-prompt", "-question", "-description", "-argument", "-result", "-tool-error", "-raw", "-reply",
                        "-variable", "-service"):
            self.assertNotIn((PLANTED + private).encode(), sent)
            self.assertNotIn(PLANTED + private, "\n".join(logs.output))
        self.assertNotIn(SECRET.encode(), sent)
        self.assertNotIn(SECRET, "\n".join(logs.output))
        roots = [step for step in self.server.spans if not step.parent]
        self.assertEqual([step.attributes["langfuse.observation.metadata.outcome"] for step in roots],
                         ["answered", "failed", "cancelled", "failed"])
        self.assertEqual(roots[3].attributes["langfuse.observation.metadata.error"], "Ask an admin to add the key.")
        self.assertEqual({step.attributes["session.id"] for step in self.server.spans}, {"talk-PRIVATE"})
        first = [step for step in self.server.spans if step.trace == roots[0].trace]
        self.assertEqual([step.name for step in first].count("lookup"), 1)
        counts = [step.attributes["langfuse.observation.usage_details"] for step in first
                  if "langfuse.observation.usage_details" in step.attributes]
        self.assertEqual(len(counts), 2)
        self.assertEqual({step.parent for step in first} - {step.id for step in first}, {""}, "every step has its place")

    def test_with_content_the_answer_arrives_as_people_saw_it(self):
        self.trace_to(include_content=True)
        self.turn()
        self.settle()
        sent = b"".join(body for *_, body in self.server.posts).decode(errors="ignore")
        for shown in ("-prompt", "-question", "-argument", "-result", "-reply"):
            self.assertIn(PLANTED + shown, sent)
        self.assertNotIn(SECRET, sent)
        headers = {name.lower(): value for name, value in self.server.posts[0][1].items()}
        self.assertEqual((headers["x-langfuse-sdk-name"], headers["x-langfuse-sdk-version"]), ("python", "4.18.0"))
        root = self.root()
        self.assertEqual((root.name, root.attributes["langfuse.observation.output"]), ("AskBase answer", "PRIVATE-reply"))
        self.assertLessEqual(set().union(*(step.attributes for step in self.server.spans)),
                             answer_tracing.ALLOWED | answer_tracing.CONTENT | FACTS)

    def test_a_stopped_answer_never_sends_content(self):
        self.trace_to(include_content=True)
        with self.assertRaises(asyncio.CancelledError):
            self.turn(hang=True)
        self.settle()
        self.assertIn("lookup", [step.name for step in self.server.spans], "a tool had already finished")
        self.assertEqual(self.root().attributes["langfuse.observation.metadata.outcome"], "cancelled")
        self.assertNotIn(b"PRIVATE-", self.server.posts[0][2].replace(b"talk-PRIVATE", b""))

    def test_two_organizations_with_the_same_public_key_stay_apart(self):
        other = self.create_org("Bravo")
        with langfuse() as second:
            second.projects = {f"{PUBLIC}:second-secret": "Second"}
            self.observability.origins |= {second.url}
            self.trace_to(include_content=True)
            self.trace_to(other, second, "second-secret", include_content=True)
            with ThreadPoolExecutor(8) as pool:
                turns = [(self.org_id, "FIRST"), (other, "SECOND")] * 8
                list(pool.map(lambda turn: self.turn(turn[0], word=turn[1]), turns))
            self.settle()
            for server, mine, theirs, pair in ((self.server, "FIRST", b"SECOND", f"{PUBLIC}:{SECRET}"),
                                               (second, "SECOND", b"FIRST", f"{PUBLIC}:second-secret")):
                self.assertEqual({step.pair for step in server.spans}, {pair})
                self.assertEqual(len({step.trace for step in server.spans}), 8)
                self.assertEqual({step.attributes["session.id"] for step in server.spans}, {f"talk-{mine}"})
                self.assertNotIn(theirs, b"".join(body for *_, body in server.posts))

    def test_a_new_secret_is_used_at_once(self):
        self.trace_to(secret="old-secret")
        self.turn()
        self.settle()
        self.assertEqual((self.server.spans, self.view().last_error), ([], "Langfuse refused the saved keys. Enter them again."))
        self.trace_to()
        self.assertIsNone(self.view().last_error)
        self.turn()
        self.settle()
        self.assertEqual(self.root().pair, f"{PUBLIC}:{SECRET}")
        self.assertIsNotNone(self.view().last_sent_at)

    def test_waiting_traces_are_dropped_when_sending_is_turned_off(self):
        """The change is only in the database, as it is for the other process."""
        changes = {"content off": lambda: self.switch(),
                   "traces off": lambda: self.switch(enabled=False, include_content=True),
                   "disconnected": lambda: self.observability.delete(self.org_id)}
        for name, change in changes.items():
            with self.subTest(name):
                self.trace_to(include_content=True)
                self.server.posts.clear()
                self.server.hold = threading.Event()
                for _ in range(4):
                    self.turn()
                while not self.server.posts:
                    time.sleep(0.02)
                change()
                self.server.hold.set()
                self.settle()
                self.assertEqual(len(self.server.posts), 1, "only the one already being sent")

    def test_off_or_not_connected_starts_nothing(self):
        self.assertFalse(self.turn().on)
        self.trace_to(enabled=False)
        self.assertFalse(self.turn().on)
        self.assertEqual((self.tracing.client, self.tracing.sender, self.server.posts), (None, None, []))

    def test_a_failure_of_our_own_never_reaches_the_answer(self):
        self.trace_to()
        for target in ("app.services.answer_tracing.AnswerTracing.start",
                       "app.repositories.observability_repository.ObservabilityRepository.get"):
            with patch(target, side_effect=RuntimeError("PRIVATE-reason")), self.assertLogs(level="WARNING") as logs:
                self.assertFalse(self.turn().on)
            self.assertNotIn("PRIVATE-reason", str(logs.output))
        self.turn()
        self.settle()
        self.assertEqual(len(self.server.posts), 1)

    def test_a_silent_server_costs_bounded_memory_and_shutdown(self):
        self.trace_to(include_content=True)
        self.server.hold = threading.Event()
        self.addCleanup(self.server.hold.set)
        for _ in range(answer_tracing.MAX_WAITING_PER_ORG + 10):
            self.turn()
        time.sleep(0.2)
        self.assertLessEqual(len(self.tracing.sender.waiting[self.org_id]), answer_tracing.MAX_WAITING_PER_ORG)
        self.assertEqual(self.tracing.recorder.traces, {})
        started = time.monotonic()
        with patch("app.services.answer_tracing.CLOSE_SECONDS", 1):
            self.tracing.close()
        self.assertLess(time.monotonic() - started, 5)

    def test_more_organizations_need_no_more_threads(self):
        self.trace_to()
        self.turn()
        self.settle()
        before = threading.active_count()
        for number in range(10):
            org_id = self.create_org(f"Org {number}")
            self.trace_to(org_id)
            self.turn(org_id)
        self.settle()
        self.assertEqual(len({step.trace for step in self.server.spans}), 11)
        self.assertLessEqual(threading.active_count(), before + answer_tracing.MAX_SENDING)

    def test_sending_is_not_recorded_as_the_organizations_usage(self):
        self.trace_to()
        with self.services.usage.scope(self.org_id, "hosted", version=1):
            self.turn()
            self.settle()
        with self.database() as db:
            self.assertEqual(db.execute("select count(*) from usage_attempts").fetchone(), (0,))

    def test_a_trace_too_large_to_accept_is_sent_without_its_content(self):
        self.trace_to(include_content=True)
        with patch("app.services.answer_tracing.MAX_BYTES", 2000):
            self.turn()
            self.settle()
        self.assertNotIn(b"PRIVATE-reply", self.server.posts[0][2])
        self.assertEqual(self.root().attributes["langfuse.observation.metadata.outcome"], "answered")

    @unittest.skipUnless(os.getenv("ASKBASE_TEST_LIVE_LANGFUSE") == "1", "Sends made-up answers to a real Langfuse project")
    def test_live_project_shows_what_was_allowed(self):
        """Set LANGFUSE_TEST_URL, LANGFUSE_TEST_PUBLIC_KEY and LANGFUSE_TEST_SECRET_KEY of a project made for testing."""
        url, public, secret = (os.environ[f"LANGFUSE_TEST_{name}"] for name in ("URL", "PUBLIC_KEY", "SECRET_KEY"))
        for content in (False, True):
            with self.subTest(content=content):
                self.observability.save(self.org_id, "user", LangfuseInput(
                    base_url=url, public_key=public, secret_key=secret, include_content=content))
                trace_id = self.turn().trace_id
                self.settle(20)
                self.assertIsNone(self.view().last_error)
                steps = self.read_back(url, (public, secret), trace_id)
                text = json.dumps(steps)
                top, = [step for step in steps if not step.get("parentObservationId")]
                self.assertEqual(top["name"], "AskBase answer")
                self.assertIn("lookup", [step["name"] for step in steps])
                self.assertEqual({step["traceId"] for step in steps}, {trace_id})
                self.assertIn('"input": 20', text)
                for private in ("-question", "-argument", "-result", "-reply"):
                    (self.assertIn if content else self.assertNotIn)(PLANTED + private, text)
                self.assertNotIn(secret, text)

    def read_back(self, url, auth, trace_id):
        """Newer servers list steps under v2; older ones return them with the trace. Both take a while to show them."""
        with httpx.Client(base_url=url, auth=auth, timeout=20) as client:
            until, before = time.monotonic() + 90, 0
            while time.monotonic() < until:
                found = client.get("/api/public/v2/observations", params={
                    "traceId": trace_id, "fields": "core,basic,io,model,usage,metadata,trace_context", "limit": 100})
                if found.status_code == 404:
                    found = client.get(f"/api/public/traces/{trace_id}")
                body = found.json() if found.is_success else {}
                steps = body.get("data") or body.get("observations") or []
                if steps and len(steps) == before:
                    return steps
                before = len(steps)
                time.sleep(4)
        self.fail("the trace did not appear")


if __name__ == "__main__":
    unittest.main()
