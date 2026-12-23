import json

from app.core.errors import ServiceError
from app.core.target import Target
from app.schemas.rag import ChatRequest
from app.services.agent_service import NO_ANSWER
from dispatch_fixture import expect_dispatch
from support import AppTestCase, agent_message, call, chat_frames, chat_result, final
from tool_adapters import day_tool
from tests.version_names import named


def test_model_script_replays_each_turn_independently():
    steps = [
        call("retrieve_knowledge", query="trial"),
        call("retrieve_knowledge", "call_2", query="expiry"),
        final("21 days. [1]", [1]),
    ]
    for _ in range(2):
        messages = [{"role": "user", "content": "Trial?"}]
        for expected in steps:
            message = agent_message(messages, {"Trial?": steps})
            assert message == expected
            messages.extend([message, {"role": "tool", "content": "[]"}])
        assert json.loads(message["content"])["answer"] == "21 days. [1]"
    for prompt in ("Hi", "How long?", "Anything?", "Invalid JSON?", "Invalid citation?"):
        messages = [{"role": "user", "content": prompt}]
        result = agent_message(messages, {})
        assert bool(result.get("tool_calls")) == (prompt != "Hi")


class AgentTests(AppTestCase):
    def owner(self):
        return self.client.get("/api/v1/auth/me").json()["id"]

    def test_no_tools_allows_greetings_and_declines_unsupported_facts(self):
        self.client.patch(self.base + "/tools/switch", json={"name": "knowledge", "enabled": False})
        self.provider.scripts["Policy?"] = [final("Invented [1]", [1])]
        with expect_dispatch({}, "Empty"):
            for question, status, text in (
                ("Hi", "conversation", "Hello! How can I help with your documents?"),
                ("Policy?", "no_answer", NO_ANSWER),
            ):
                result = chat_result(self.client.post(self.base + "/chat", json={"question": question}))
                assert result["status"] == status and text in result["answer"]
                assert not result["citations"] and "Invented" not in result["answer"]
        assert [path for path, _ in self.provider.requests] == ["/api/v1/chat/completions"] * 2

    def test_session_retains_latest_selection_and_resolved_version_per_answer(self):
        self.upload()
        session = None
        for target in ("draft", "latest", "v1", "latest"):
            if target == "latest":
                assert self.client.post(self.base + "/versions", json=named()).status_code == 201
            answer = chat_result(self.client.post(self.base + "/chat", json={
                "target": target, "session_id": session, "question": "Hello",
            }))
            session = answer["session_id"]
        rows = self.client.get(f"{self.base}/sessions/{session}/messages").json()
        assert [(r["retrieval"]["requested_target"], r["retrieval"]["target"]) for r in rows[1::2]] == [
            ("draft", "draft"), ("latest", "v1"), ("v1", "v1"), ("latest", "v2"),
        ]

    def test_draft_switch_matrix_matches_prompt_capabilities_and_dispatch(self):
        self.upload()
        self.enterContext(day_tool())
        query = "Show the policy and calculate the date interval."
        for knowledge, dates in ((False, False), (False, True), (True, False), (True, True)):
            with self.subTest(knowledge=knowledge, dates=dates):
                for name, enabled in (("knowledge", knowledge), ("test.days", dates)):
                    change = self.client.patch(self.base + "/tools/switch", json={"name": name, "enabled": enabled})
                    self.assertEqual(change.status_code, 204)
                expected = {}
                calls = []
                if knowledge:
                    expected["retrieve_knowledge"] = 1
                    calls.extend(call("retrieve_knowledge", "policy", query="policy")["tool_calls"])
                if dates:
                    expected["day_count"] = 1
                    calls.extend(call("day_count", "days", start="2024-02-28", end="2024-03-01")["tool_calls"])
                self.provider.scripts[query] = [{"role": "assistant", "content": json.dumps({
                    "kind": "conversation", "answer": "I can help with what is enabled.", "citation_ids": [],
                })}]
                with expect_dispatch({}, "Capabilities"):
                    response = chat_result(self.client.post(self.base + "/chat", json={"question": query}))
                answer = response["answer"]
                assert answer == "I can help with what is enabled." and response["status"] == "conversation"
                request = self.provider.requests[-1][1]
                prompt = request["messages"][0]["content"]
                assert ("day_count" in prompt) == dates
                # The knowledge tool reaches the model as a bound tool, checked below. The prompt never offers it when off.
                assert knowledge or "retrieve_knowledge" not in prompt
                assert {tool["function"]["name"] for tool in request.get("tools", [])} == set(expected)
                if calls:
                    ids = list(range(1, len(calls) + 1))
                    result = final("Result " + " ".join(f"[{i}]" for i in ids), ids)
                    self.provider.scripts[query] = [
                        {"role": "assistant", "content": None, "tool_calls": calls}, *([result] * len(calls))
                    ]
                else:
                    self.provider.scripts[query] = [call("retrieve_knowledge", query="policy")]
                with expect_dispatch(expected, "Draft"):
                    response = self.client.post(self.base + "/chat", json={"question": query})
                if calls:
                    assert len(chat_result(response)["citations"]) == len(calls)
                else:
                    assert chat_frames(response)[-1]["type"] == "run.failed"

    def test_four_allowed_calls_and_fifth_attempt(self):
        self.upload()
        query = "Compare four topics"
        calls = [call("retrieve_knowledge", str(i), query=f"policy {i}") for i in range(5)]
        for steps, status in ((calls[:4] + [final("30 days. [1]", [1])], "answered"), (calls, "no_answer")):
            self.provider.scripts[query] = steps
            self.provider.requests.clear()
            with expect_dispatch({"retrieve_knowledge": 4}, status):
                response = self.client.post(self.base + "/chat", json={"question": query})
            attempts = [body for path, body in self.provider.requests if path.endswith("/chat/completions")]
            assert len(attempts) == 5 and not attempts[-1].get("tools")
            assert chat_result(response)["status"] == status
            events = chat_frames(response)
            assert [e["type"] for e in events].count("tool.completed") == 4
            assert len([e for e in events if e["type"].startswith("run.")]) == 2

    def test_parallel_budget_checked_before_dispatch_and_failed_turn_is_atomic(self):
        batch = call("retrieve_knowledge", query="policy")
        batch["tool_calls"] = [call("retrieve_knowledge", str(i), query=str(i))["tool_calls"][0] for i in range(5)]
        self.provider.scripts["Parallel"] = [batch, *[None] * 4, final("Ask me one of these first.", [], "conversation")]
        self.provider.requests.clear()
        response = self.client.post(self.base + "/chat", json={"question": "Parallel"})
        assert (chat_result(response)["status"], chat_result(response)["answer"]) == ("conversation", "Ask me one of these first.")
        told = self.provider.requests[-1][1]
        assert len(self.provider.requests) == 2 and not told.get("tools") and "were not run" in told["messages"][-1]["content"]
        assert "tool.called" not in response.text
        failed = self.client.post(self.base + "/chat", json={"question": "Invalid JSON?"})
        assert chat_frames(failed)[-1]["type"] == "run.failed"
        assert len(self.client.get(self.base + "/sessions").json()) == 1

    def test_multiple_queries_share_evidence_and_skip_greetings(self):
        self.upload()
        self.provider.scripts["Trial?"] = [
            call("retrieve_knowledge", query="trial"),
            call("retrieve_knowledge", "second", query="expiry"),
            final("30 days. [1]", [1]),
        ]
        agent, user = self.services.agent, self.owner()
        self.provider.requests.clear()
        agent.chat(self.org_id, ChatRequest(question="Hi"), Target.draft(), user_id=user)
        self.assertEqual(len(self.provider.requests), 1)
        response = agent.chat(self.org_id, ChatRequest(question="Trial?"), Target.draft(), user_id=user)
        self.assertEqual([(p.id, p.search) for p in response.retrieval.passages], [(1, 1), (1, 2)])
        self.assertEqual(
            [b["input"] for path, b in self.provider.requests if path.endswith("embeddings")],
            [["trial"], ["expiry"]],
        )
        self.assertEqual(len(response.citations), 1)

    def test_repeated_query_stops_and_a_removed_version_aborts(self):
        self.upload()
        agent, user = self.services.agent, self.owner()
        self.provider.scripts["Repeat"] = [call("retrieve_knowledge", str(i), query="policy") for i in range(2)] + [final("30 days. [1]", [1])]
        response = agent.chat(self.org_id, ChatRequest(question="Repeat"), Target.draft(), user_id=user)
        self.assertEqual(response.status, "answered")
        self.assertEqual(len(response.retrieval.passages), 1)
        agent.versions.create(self.org_id, **named(), source=Target.draft())
        agent.versions.create(self.org_id, **named(), source=Target.draft())
        agent.versions.delete(self.org_id, 1)
        with self.assertRaises(ServiceError) as caught:
            agent.chat(self.org_id, ChatRequest(question="How long?"), Target.of_version(1), user_id=user)
        self.assertEqual((caught.exception.status_code, caught.exception.detail), (404, "Version not found."))

    def test_history_filters_old_activity_fields_and_respects_visibility(self):
        from unittest.mock import patch

        trace = {"passages": [], "latency_ms": 1, "activity": [{
            "name": "retrieve_knowledge", "toolCallId": "id", "status": "complete",
            "input": {"query": "private-query", "label": "Search"}, "output": "private-result",
        }]}
        with patch.object(self.api.conversations.repository, "messages", return_value=[{"retrieval": trace}]):
            rows = self.api.conversations.messages(self.org_id, "s", 100, 0)
            assert "private" not in json.dumps(rows)
            assert rows[0]["retrieval"]["activity"][0]["input"] == {"label": "Search"}
            self.client.patch(self.base + "/tools", json={"workspace_activity": False})
            assert "activity" not in self.api.conversations.messages(self.org_id, "s", 100, 0)[0]["retrieval"]

    def test_event_observer_only_reports_permitted_data(self):
        from app.agent_events.wire import Events

        self.upload()
        agent, user = self.services.agent, self.owner()
        for visible, public in ((True, False), (False, True), (True, True)):
            frames = []
            events = Events(frames.append, visible=visible, public=public)
            events.emit("run.started")
            response = agent.chat(self.org_id, ChatRequest(question="private-query"), Target.draft(), events=events,
                                user_id=user)
            events.finish("msg", response.answer, {"status": response.status})
            assert [e["sequence"] for e in frames] == list(range(1, len(frames) + 1))
            assert len(events.activity) == int(visible)
            assert "private-query" not in json.dumps(frames)
            assert "Returns are accepted" not in json.dumps(frames)
            if visible:
                assert frames[1]["toolCall"]["toolCallId"] == frames[3]["result"]["toolCallId"]

    def test_long_multilingual_passage_is_bounded_and_citable(self):
        from unittest.mock import patch

        from app.schemas.rag import Citation
        from app.tools.runtime import MAX_EVIDENCE_BYTES

        text = "世界" * 4000
        hit = Citation(
            id=1,
            document_id="a",
            chunk=1,
            page=None,
            chunk_size=8000,
            chunk_overlap=0,
            filename="demo.md",
            text=text,
            score=1,
        )
        with patch("app.tools.knowledge.search", return_value=[hit]):
            result = chat_result(self.client.post(self.base + "/chat", json={"question": "How long?"}))
        citation = result["citations"][0]
        content = self.provider.requests[-1][1]["messages"][-1]["content"]
        assert len(content.encode()) <= MAX_EVIDENCE_BYTES
        assert citation["truncated"] and text.startswith(citation["text"])
        assert citation["text"] == json.loads(content)[0]["text"]

    def test_inline_citations_are_authoritative_and_years_are_preserved(self):
        self.upload()
        self.provider.scripts["Check"] = [call("retrieve_knowledge", query="policy"), final("30 days [2024] [1][1]", [])]
        result = chat_result(self.client.post(self.base + "/chat", json={"question": "Check"}))
        assert result["status"] == "answered"
        assert len(result["citations"]) == 1 and "[2024]" in result["answer"]

    def test_a_reply_that_names_its_source_without_a_marker_is_cited(self):
        self.upload()
        for text, ids, kind, shown in (
            ("30 days.", [1, 1], "answer", True), ("30 days.", ["1"], "conversation", True),
            ("30 days.", [], "answer", False), ("30 days.", [1, 9], "answer", False), ("30 days [9].", [1], "answer", False),
        ):
            with self.subTest(text=text, ids=ids, kind=kind):
                self.provider.scripts["Check"] = [call("retrieve_knowledge", query="policy"), final(text, ids, kind)]
                result = chat_result(self.client.post(self.base + "/chat", json={"question": "Check"}))
                assert (result["answer"], result["status"]) == ((text, "answered") if shown else (NO_ANSWER, "no_answer"))
                assert [c["id"] for c in result["citations"]] == ([1] if shown else [])

    def test_replies_without_evidence_are_the_models_own_words(self):
        for kind, status in (("conversation", "conversation"), ("insufficient_information", "no_answer")):
            with self.subTest(kind=kind):
                self.provider.scripts["Check"] = [final("We help with returns. What do you need?", [], kind)]
                result = chat_result(self.client.post(self.base + "/chat", json={"question": "Check"}))
                assert (result["answer"], result["status"]) == ("We help with returns. What do you need?", status)
                assert not result["citations"]

    def test_replies_that_fail_the_citation_check_are_replaced(self):
        for text, ids, kind in (
            ("Lifetime returns.", [], "answer"),
            ("Lifetime returns [7].", [7], "conversation"),
            ("Lifetime returns [7].", [], "insufficient_information"),
            ("Lifetime returns.", [1], "conversation"),
            ("  ", [], "conversation"),
        ):
            with self.subTest(text=text, ids=ids, kind=kind):
                self.provider.scripts["Check"] = [final(text, ids, kind)]
                result = chat_result(self.client.post(self.base + "/chat", json={"question": "Check"}))
                assert (result["answer"], result["status"]) == (NO_ANSWER, "no_answer")

    def test_prompt_sends_questions_about_the_organization_to_knowledge(self):
        self.upload()
        chat_result(self.client.post(self.base + "/chat", json={"question": "what services are you giving me"}))
        prompt = next(body for path, body in self.provider.requests if path.endswith("completions"))["messages"][0]["content"]
        assert "You speak for the organization" in prompt and "What do you offer?" in prompt
        assert "intent (" not in prompt

    def test_multilingual_evidence_includes_later_ranks(self):
        from unittest.mock import patch
        from app.schemas.rag import Citation
        from app.tools.runtime import MAX_EVIDENCE_BYTES
        hits = [Citation(id=i, document_id="d", chunk=i, page=None, chunk_size=1000, chunk_overlap=0,
                         filename="news.md", text="世界" * 500, score=1) for i in range(1, 6)]
        with patch("app.tools.knowledge.search", return_value=hits):
            self.provider.scripts["Check"] = [call("retrieve_knowledge", query="policy"), final("Source [1][5]", [5])]
            result = chat_result(self.client.post(self.base + "/chat", json={"question": "Check"}))
        content = self.provider.requests[-1][1]["messages"][-1]["content"]
        assert len(json.loads(content)) == 5 and len(content.encode()) <= MAX_EVIDENCE_BYTES
        assert [c["id"] for c in result["citations"]] == [1, 5]
