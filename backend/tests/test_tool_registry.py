"""Exercise an extra tool through the real agent, SSE, session storage and API boundaries."""

import asyncio
import json
from dataclasses import replace
from unittest.mock import patch

import support
from app.agent_events.wire import Events
from app.core.errors import ServiceError
from app.core.target import Target
from app.schemas.rag import ChatRequest, Citation
from app.services.tool_service import SCRAPERS
from app.tools import registry
from app.tools.practice import ToolTest
from app.tools.runtime import MAX_EVIDENCE_BYTES, MAX_GUIDANCE_BYTES, Turn
from langchain_core.tools import ToolException
from support import AppTestCase, call, chat_frames, chat_result, final
from tool_adapters import GuidedAdapter, TicketAdapter
from version_names import DEFAULT_TOOLS


def batch(*steps):
    return {"role": "assistant", "content": None, "tool_calls": [s["tool_calls"][0] for s in steps]}


class RegistryTests(AppTestCase):
    def setUp(self):
        super().setUp()
        self.adapter = TicketAdapter(self.org_id)
        self.enterContext(patch.object(registry, "DRAFT_GROUPS", (*registry.DRAFT_GROUPS, self.adapter.group)))
        self.user_id = self.client.get("/api/v1/auth/me").json()["id"]
        self.agent = self.services.agent
        assert self.client.patch(self.base + "/tools/switch", json={"name": "support.ticket", "enabled": True}).status_code == 204

    def ask(self, question, *steps, **options):
        self.provider.scripts[question] = steps
        return self.client.post(self.base + "/chat", json={"question": question, **options})

    def allow(self, bound, *operation_ids):
        """Widens this turn's policy to more test operations, so `register` reaches the check under test."""
        bound.policy = replace(bound.policy, python=bound.policy.python | set(operation_ids))

    def turn(self, **options):
        return Turn(
            self.org_id,
            Target.draft(),
            self.agent.versions.pipeline(self.org_id, Target.draft()),
            None,
            self.agent.retrieval,
            user_id=self.user_id,
            **options,
        )

    def test_a_failed_search_goes_to_the_model_in_chat_and_fails_an_evaluation_case(self):
        settings = self.agent.versions.pipeline(self.org_id, Target.draft())
        failing = patch.object(self.agent.retrieval, "search", side_effect=ServiceError(502, "Invalid embedding batch."))
        steps = (call("retrieve_knowledge", query="coverage"), final("The search did not work.", [], "conversation"))
        with failing:
            assert chat_result(self.ask("What is covered?", *steps))["answer"] == "The search did not work."
            self.provider.scripts["What is covered?"] = steps
            with self.agent.usage.scope(self.org_id, "evaluation"), self.assertRaisesRegex(ServiceError, "Invalid embedding batch"):
                self.agent.evaluate(self.org_id, Target.draft(), "What is covered?", settings, ToolTest())

    def test_instructions_follow_only_authorized_declarations(self):
        path = self.base + "/tools/instructions"
        for name, text in (("knowledge", "  Find return policies. "), ("python.support.ticket", "Use a ticket number.")):
            assert self.client.put(path, json=dict(name=name, text=text)).status_code == 204
        assert self.client.put(path, json=dict(name="knowledge", text="x" * 401)).status_code == 422
        assert self.client.put(path, json=dict(name="unknown", text="x")).status_code == 404
        other = self.base_of(self.create_org("Other"))
        assert self.client.get(other + "/tools").json()["instructions"] == {}
        assert self.client.get(self.base + "/tools").json()["instructions"]["knowledge"] == "Find return policies."
        self.ask("Hi", final("Hi", [], "conversation"))
        tools = {t["function"]["name"]: t["function"]["description"] for t in self.provider.requests[-1][1]["tools"]}
        assert "Find return policies." in tools["retrieve_knowledge"]
        assert "Use a ticket number." in tools["lookup_ticket"]
        assert "ticket number." not in tools["retrieve_knowledge"]
        evaluation = registry.ToolRegistry(replace(self.turn(), testing=ToolTest()), self.agent.tools, "")
        assert [tool.name for tool in evaluation.tools()] == ["retrieve_knowledge"]
        assert "Find return policies." in evaluation.tools()[0].description
        assert self.client.patch(self.base + "/tools/switch", json=dict(name="knowledge", enabled=False)).status_code == 204
        self.ask("Hello", final("Hello", [], "conversation"))
        assert "Find return policies." not in json.dumps(self.provider.requests[-1][1])
        assert self.client.put(path, json=dict(name="knowledge", text="  ")).status_code == 204
        assert self.client.get(self.base + "/tools").json()["instructions"] == {"python.support.ticket": "Use a ticket number."}

    def test_ticket_alone_with_web_off_then_disable_in_same_session(self):
        response = self.ask("Status of ticket 42?", call("lookup_ticket", ticket=42), final("Open [1]", [1]))
        result = chat_result(response)
        assert self.adapter.calls == [(self.org_id, self.user_id, 42)]
        assert not any(path.endswith("embeddings") for path, _ in self.provider.requests)
        body = self.provider.requests[-1][1]
        prompt = body["messages"][0]["content"]
        assert "lookup_ticket" in prompt and "Web access is off" in prompt
        assert "at most 2 calls per turn across lookup_ticket" in prompt
        assert "Only indexed knowledge" not in prompt and "web calls" not in prompt
        assert self.user_id not in json.dumps(body)
        assert [(c["kind"], c["id"], c["text"]) for c in result["citations"]] == [("tool", 1, "Open")]
        activity = [f for f in chat_frames(response) if f["type"].startswith("tool.")]
        assert activity[0]["toolCall"]["input"] == {"provider": "Support", "label": "Look up ticket"}
        assert "Open" not in json.dumps(activity) and '"ticket": 42' not in json.dumps(activity)
        session = result["session_id"]
        saved = self.client.get(f"{self.base}/sessions/{session}/messages").json()[-1]
        assert saved["citations"] == result["citations"]
        self.adapter.enabled.clear()
        chat_result(self.ask("Still available?", final("Unavailable", [], "conversation"), session_id=session))
        assert "lookup_ticket" not in json.dumps(self.provider.requests[-1][1]["tools"])
        assert "lookup_ticket" not in self.provider.requests[-1][1]["messages"][0]["content"]

    def test_member_and_org_are_bound_by_server_and_other_contexts_exclude_draft_tools(self):
        other = self.base_of(self.create_org("No tickets"))
        self.provider.scripts["Check"] = [call("lookup_ticket", ticket=42)]
        response = self.client.post(other + "/chat", json={"question": "Check", "org_id": self.org_id})
        assert chat_frames(response)[-1]["type"] == "run.failed"
        assert "lookup_ticket" not in json.dumps(self.provider.requests[-1][1]["tools"])
        turn = self.turn()
        # Versions 1 and 2 need not exist here: only what their frozen tools allow is under test.
        self.enterContext(patch.object(self.agent.versions, "tools", return_value=DEFAULT_TOOLS))
        for scoped in (
            replace(turn, testing=ToolTest()),
            replace(turn, target=Target.of_version(1)),
            replace(turn, target=Target.of_version(2)),
            replace(turn, events=Events(lambda _: None, visible=True, public=True)),
        ):
            tools = registry.ToolRegistry(scoped, self.agent.tools, "Check")
            assert list(tools.operations) == ["retrieve_knowledge"]
            with self.assertRaises(ServiceError):
                tools.register(self.adapter.group(turn, self.agent.tools, "Check").operations[0])
        with self.assertRaises(ServiceError):
            registry.ToolRegistry(replace(turn, user_id="removed-user"), self.agent.tools, "Check")
        with self.assertRaises(ServiceError):
            registry.ToolRegistry(replace(turn, user_id=None), self.agent.tools, "Check")
        assert not self.adapter.calls

    def test_revocation_after_model_request_and_before_dispatch(self):
        original = support.agent_message

        def revoke(messages, scripts):
            self.adapter.enabled.clear()
            return original(messages, scripts)

        with patch.object(support, "agent_message", revoke):
            response = self.ask("Check", call("lookup_ticket", ticket=42))
        assert chat_frames(response)[-1]["type"] == "run.failed"
        assert self.client.get(self.base + "/sessions").json() == []
        self.adapter.enabled.add(self.org_id)
        bound = registry.ToolRegistry(self.turn(), self.agent.tools, "Check")
        bound.prepare([{"name": "lookup_ticket", "args": {"ticket": 42}}])
        self.adapter.enabled.clear()
        lookup = next(t for t in bound.tools() if t.name == "lookup_ticket")
        with self.assertRaisesRegex(ServiceError, "revoked"):
            asyncio.run(lookup.ainvoke({"ticket": 42}))
        assert not self.adapter.calls

    def test_mixed_parallel_calls_keep_distinct_budgets_and_citations(self):
        self.upload()
        path = self.base + "/settings/integrations/contextdev"
        adapter = SCRAPERS["contextdev"]
        with patch.object(adapter, "scrape"):
            assert self.client.post(path, json={"api_key": "fixture"}).status_code == 204
            assert self.client.post(path + "/test", json={"url": "https://example.org/"}).status_code == 204
        assert (
            self.client.patch(
                self.base + "/tools", json={"search_news": "contextdev", "web_call_limit": 1}
            ).status_code
            == 204
        )
        answer = final("Ticket, news and policy [1] [2] [3]", [1, 2, 3])
        parallel = batch(
            call("lookup_ticket", ticket=42),
            call("search_news", "news", query="news"),
            call("retrieve_knowledge", "policy", query="policy"),
        )
        with patch.object(
            adapter, "send", return_value={"data": [{"url": "https://example.org/", "title": "News"}]}
        ) as send:
            result = chat_result(self.ask("Ticket 42, news and policy", parallel, answer, answer, answer))
        assert len(self.adapter.calls) == 1 and send.call_count == 1
        assert {c["kind"] for c in result["citations"]} == {"web", "indexed", "tool"}
        assert {p["search"] for p in result["retrieval"]["passages"]} == {1, 2, 3}

    def test_invalid_sibling_rejects_whole_batch(self):
        for sibling in (
            call("unknown", "two"),
            call("lookup_ticket", ticket=91),
            call("lookup_ticket", "two", ticket="bad"),
            call("lookup_ticket", "two", ticket=42),
            call("lookup_ticket", "two", ticket=7, org_id="other"),
        ):
            response = self.ask("Check", batch(call("lookup_ticket", ticket=42), sibling))
            assert chat_frames(response)[-1]["type"] in {"run.failed", "run.completed"}
        assert not self.adapter.calls

    def test_tool_budget_counts_prior_calls_and_rejects_entire_next_batch(self):
        response = self.ask(
            "Check",
            call("lookup_ticket", ticket=1),
            batch(call("lookup_ticket", "two", ticket=2), call("lookup_ticket", "three", ticket=3)),
            None, final("Ticket [1]", [1]),
        )
        assert chat_result(response)["status"] == "answered"
        assert self.adapter.calls == [(self.org_id, self.user_id, 1)]

    def test_duplicate_ids_and_ambiguous_names_fail_registration(self):
        bound = registry.ToolRegistry(self.turn(), self.agent.tools, "Check")
        lookup = bound.operations["lookup_ticket"]
        with self.assertRaises(ServiceError) as refused:
            bound.register(replace(lookup, name="other_lookup", operation_id="other"))
        assert refused.exception.status_code == 403 and list(bound.operations) == ["retrieve_knowledge", "lookup_ticket"]
        self.allow(bound, "other")
        for change in (
            {"name": "other"},
            {"operation_id": "other", "name": "LOOKUP_TICKET"},
            {"name": "bad name", "operation_id": "other"},
            {"budgets": ("unknown",)},
            {"check_access": None},
            {"connection_id": None},
        ):
            with self.assertRaises(ValueError):
                bound.register(replace(lookup, **change))

    def test_duplicate_evidence_keys_across_connections_and_replay_protection(self):
        turn = self.turn()
        bound = registry.ToolRegistry(turn, self.agent.tools, "Check")
        other = replace(
            bound.operations["lookup_ticket"],
            name="other_lookup",
            operation_id="other.ticket",
            connection_id="other",
        )
        self.allow(bound, "other.ticket")
        bound.register(other)
        bound.prepare([{"name": name, "args": {"ticket": 1}} for name in ("lookup_ticket", "other_lookup")])
        tools = {tool.name: tool for tool in bound.tools()}
        for name in ("lookup_ticket", "other_lookup"):
            asyncio.run(tools[name].ainvoke({"ticket": 1}))
        assert [c.id for c in turn.evidence.values()] == [1, 2]
        with self.assertRaises(ServiceError):
            asyncio.run(tools["other_lookup"].ainvoke({"ticket": 1}))

    def test_adapter_error_is_private_and_cancellation_is_atomic(self):
        self.adapter.error = ToolException("private provider text")
        response = self.ask("Check", call("lookup_ticket", ticket=42))
        assert chat_frames(response)[-1]["type"] == "run.failed"
        assert "private provider text" not in response.text + json.dumps(self.provider.requests)
        self.adapter.error = None
        events = Events(
            lambda event: events.cancel() if event["type"] == "tool.called" else None, public=False, visible=True
        )
        execute = self.api.conversations.prepare(
            self.org_id, self.user_id, ChatRequest(question="Check")
        )
        with self.assertRaises(asyncio.CancelledError):
            execute(events)
        assert len(self.adapter.calls) == 1
        assert self.client.get(self.base + "/sessions").json() == []

    def test_real_membership_removal_invalidates_pending_call(self):
        path = self.base + "/members"
        added = self.client.post(path, json={"email": "reader@example.org", "password": support.PASSWORD})
        assert added.status_code == 201
        user_id = added.json()["user_id"]
        turn = replace(self.turn(), user_id=user_id)
        bound = registry.ToolRegistry(turn, self.agent.tools, "Check")
        bound.prepare([{"name": "lookup_ticket", "args": {"ticket": 42}}])
        assert self.client.delete(path + "/" + user_id).status_code == 204
        lookup = next(t for t in bound.tools() if t.name == "lookup_ticket")
        with self.assertRaises(ServiceError):
            asyncio.run(lookup.ainvoke({"ticket": 42}))
        assert not self.adapter.calls

    def test_no_partial_dispatch_with_correctable_web_query_then_retry(self):
        path = self.base + "/settings/integrations/firecrawl"
        adapter = SCRAPERS["firecrawl"]
        with patch.object(adapter, "scrape"):
            assert self.client.post(path, json={"api_key": "fixture"}).status_code == 204
            assert self.client.post(path + "/test", json={"url": "https://example.org/"}).status_code == 204
        assert self.client.patch(self.base + "/tools", json={"search_web": "firecrawl"}).status_code == 204
        rejected = batch(call("lookup_ticket", ticket=42), call("search_web", "foreign", query="private history"))
        retry = call("lookup_ticket", "retry", ticket=42)
        with patch.object(adapter, "send") as send:
            result = chat_result(self.ask("Check ticket", rejected, retry, retry, final("Open [1]", [1])))
            send.assert_not_called()
        assert result["citations"][0]["text"] == "Open"
        assert self.adapter.calls == [(self.org_id, self.user_id, 42)]

    def test_web_assignment_removed_during_preflight(self):
        path = self.base + "/settings/integrations/firecrawl"
        adapter = SCRAPERS["firecrawl"]
        with patch.object(adapter, "scrape"):
            assert self.client.post(path, json={"api_key": "fixture"}).status_code == 204
            assert self.client.post(path + "/test", json={"url": "https://example.org/"}).status_code == 204
        assert self.client.patch(self.base + "/tools", json={"scraper": "firecrawl"}).status_code == 204
        url = "https://example.org/"

        def revoke(value, origins):
            self.agent.tools.update(self.org_id, {"scraper": None})
            return value

        with patch("app.tools.scrapers.check_page", revoke), patch.object(adapter, "request") as send:
            response = self.ask("Read " + url, call("scrape_page", url=url))
            send.assert_not_called()
        assert chat_frames(response)[-1]["type"] == "run.failed"
        assert self.client.get(self.base + "/sessions").json() == []

    def test_global_budget_covers_independently_valid_tools(self):
        mixed = batch(
            call("lookup_ticket", "one", ticket=1),
            call("lookup_ticket", "two", ticket=2),
            call("retrieve_knowledge", "three", query="a"),
            call("retrieve_knowledge", "four", query="b"),
            call("retrieve_knowledge", "five", query="c"),
        )
        with patch("app.tools.knowledge.search") as search:
            response = self.ask("Too many", mixed, *[None] * 4, final("Ask for less.", [], "conversation"))
            assert chat_result(response)["answer"] == "Ask for less."
            search.assert_not_called()
        assert not self.adapter.calls

    def test_invalid_connector_evidence_cannot_appear_in_a_saved_response(self):
        turn = self.turn()
        bound = registry.ToolRegistry(turn, self.agent.tools, "Check")
        lookup = bound.operations["lookup_ticket"]

        async def wrong_kind(args):
            return [
                Citation(
                    id=1,
                    kind="web",
                    filename="Not a ticket",
                    text="private",
                    page=None,
                    chunk=1,
                    chunk_size=7,
                    chunk_overlap=0,
                    score=None,
                )
            ]

        self.allow(bound, "bad.tool")
        bound.register(replace(lookup, name="bad_tool", operation_id="bad.tool", execute=wrong_kind))
        bound.prepare([{"name": "bad_tool", "args": {"ticket": 1}}])
        invalid = next(t for t in bound.tools() if t.name == "bad_tool")
        with self.assertRaisesRegex(ServiceError, "invalid evidence"):
            asyncio.run(invalid.ainvoke({"ticket": 1}))
        assert not turn.evidence and not turn.web_urls and not turn.trace.passages

    def test_draft_always_has_its_web_tools_until_they_are_turned_off(self):
        path = self.base + "/settings/integrations/firecrawl"
        with patch.object(SCRAPERS["firecrawl"], "scrape"):
            assert self.client.post(path, json={"api_key": "fixture"}).status_code == 204
            assert self.client.post(path + "/test", json={"url": "https://example.org/"}).status_code == 204
        assert self.client.patch(self.base + "/tools", json={"search_web": "firecrawl"}).status_code == 204
        bound = registry.ToolRegistry(self.turn(), self.agent.tools, "news")
        assert self.client.patch(self.base + "/tools/switch", json={"name": "web", "enabled": False}).status_code == 404
        # A pause that an older release saved no longer applies, and is not mistaken for a tool.
        self.services.tools.repository.switch(self.org_id, "web", False)
        assert "search_web" in registry.ToolRegistry(self.turn(), self.agent.tools, "news").operations
        assert "web" not in self.services.tools.draft_policy(self.org_id).python
        assert "web_enabled" not in self.client.get(self.base + "/tools").json()
        assert self.client.patch(self.base + "/tools", json={"search_web": None}).status_code == 204
        assert "search_web" not in registry.ToolRegistry(self.turn(), self.agent.tools, "news").operations
        with self.assertRaises(ServiceError):
            bound.prepare([{"name": "search_web", "args": {"query": "news"}}])


class GuidedToolTests(AppTestCase):
    """A tool with several steps has more calls, and what only guides the model is never a source."""

    def setUp(self):
        super().setUp()
        self.adapter = GuidedAdapter()
        self.enterContext(patch.object(registry, "DRAFT_GROUPS", (*registry.DRAFT_GROUPS, self.adapter.group)))

    def allow(self, on=True):
        """The test tool is switched on in the policy itself: the Tools page lists one switch per operation."""
        policy = self.services.tools.draft_policy
        return patch.object(self.services.tools, "draft_policy",
                            lambda org_id: replace(policy(org_id), python=frozenset({"test.guided"} if on else ()), live=False))

    def ask(self, question, *steps):
        self.provider.scripts[question] = steps
        self.provider.requests.clear()
        return self.client.post(self.base + "/chat", json={"question": question})

    def told(self):
        return [message["content"] for message in self.provider.requests[-1][1]["messages"] if message["role"] == "tool"]

    def test_the_budget_and_the_prompt_belong_to_the_turn(self):
        nothing = final("Nothing.", [], "insufficient_information")
        self.ask("Plain?", nothing)
        plain = self.provider.requests[0][1]["messages"][0]["content"]
        assert "at most 4 calls" in plain and "Guide first" not in plain and "Web access is off for this turn." in plain
        with self.allow():
            self.ask("Guided?", nothing)
            guided = self.provider.requests[0][1]["messages"][0]["content"]
            assert "at most 6 calls" in guided and guided.count("Guide first, then fetch.") == 1 and "Web access is off" not in guided
            steps = [call("fetch", f"c{n}", step=str(n)) for n in range(7)]
            assert chat_result(self.ask("Six?", *steps[:6], final("Six. [6]", [6])))["status"] == "answered"
            assert len(self.told()) == 6 and "tools" not in self.provider.requests[-1][1]
            # The seventh is refused whether it is asked for alone or in one batch with the others.
            assert chat_result(self.ask("Seven?", *steps))["status"] == "no_answer"
            asked = self.ask("Batch?", batch(*steps), *[None] * 6, final("Ask for less.", [], "conversation"))
            assert chat_result(asked)["answer"] == "Ask for less." and "tool.called" not in asked.text
            assert len(self.told()) == 7 and all("were not run" in str(text) for text in self.told())
        with self.allow(False):
            self.ask("Off?", nothing)
            assert self.provider.requests[0][1]["messages"][0]["content"] == plain

    def test_four_calls_stay_the_limit_without_such_a_tool(self):
        steps = [call("retrieve_knowledge", f"c{n}", query=f"topic {n}") for n in range(5)]
        self.upload()
        result = chat_result(self.ask("Four?", *steps[:4], final("Four. [1]", [1])))
        assert result["status"] == "answered" and len(self.told()) == 4 and "tools" not in self.provider.requests[-1][1]

    def test_guidance_is_not_a_source_and_takes_no_room_from_sources(self):
        self.adapter.text = "é" * 5000
        seen = []
        original = self.adapter.group

        def group(turn, *args):
            seen.append(turn)
            return original(turn, *args)

        with self.allow(), patch.object(registry, "DRAFT_GROUPS", (*registry.BUILT_IN_GROUPS, group)):
            result = chat_result(self.ask("Cite the guide?", call("guide", step="a"), final("As the guide says. [1]", [1])))
            assert result["status"] == "no_answer" and not result["citations"] and not result["retrieval"]["passages"]
            assert self.told() == ["é" * (MAX_GUIDANCE_BYTES // 2)] and seen[-1].remaining == MAX_EVIDENCE_BYTES
            result = chat_result(self.ask("Both at once?", batch(call("guide", "g", step="a"), call("fetch", "f", step="b")), None,
                                          final("Ready. [1]", [1])))
            assert [source["filename"] for source in result["citations"]] == ["Guided"]
            assert [(step["name"], step.get("count")) for step in result["retrieval"]["activity"]] == [("guide", None), ("fetch", 1)]
            assert seen[-1].evidence_limit == MAX_EVIDENCE_BYTES * 3 // 4

    def test_a_guidance_tool_that_returns_anything_else_fails(self):
        self.adapter.text = ["not text"]
        with self.allow():
            last = chat_frames(self.ask("Odd?", call("guide", step="a"), final("Never sent.", [], "conversation")))[-1]
            assert last["type"] == "run.failed" and last["message"] == "The tool returned invalid guidance."
