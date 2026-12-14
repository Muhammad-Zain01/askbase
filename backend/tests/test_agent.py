import json

from app.core.errors import ServiceError
from app.repositories.vector_repository import Target
from app.schemas.rag import ChatRequest
from support import AppTestCase, agent_message, call, chat_frames, chat_result, final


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
    def test_parallel_budget_checked_before_dispatch_and_failed_turn_is_atomic(self):
        batch = call("retrieve_knowledge", query="policy")
        batch["tool_calls"] = [call("retrieve_knowledge", str(i), query=str(i))["tool_calls"][0] for i in range(5)]
        self.provider.scripts["Parallel"] = [batch]
        response = self.client.post(self.base + "/chat", json={"question": "Parallel"})
        assert chat_result(response)["status"] == "no_answer"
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
        rag = self.app.state.conversation_controller.service.rag
        self.provider.requests.clear()
        rag.chat(self.org_id, ChatRequest(question="Hi"), Target.draft())
        self.assertEqual(len(self.provider.requests), 1)
        response = rag.chat(self.org_id, ChatRequest(question="Trial?"), Target.draft())
        self.assertEqual([(p.id, p.search) for p in response.retrieval.passages], [(1, 1), (1, 2)])
        self.assertEqual(
            [b["input"] for path, b in self.provider.requests if path.endswith("embeddings")],
            [["trial"], ["expiry"]],
        )
        self.assertEqual(len(response.citations), 1)

    def test_repeated_query_stops_and_live_switch_aborts(self):
        self.upload()
        rag = self.app.state.conversation_controller.service.rag
        self.provider.scripts["Repeat"] = [call("retrieve_knowledge", str(i), query="policy") for i in range(2)] + [final("30 days. [1]", [1])]
        response = rag.chat(self.org_id, ChatRequest(question="Repeat"), Target.draft())
        self.assertEqual(response.status, "answered")
        self.assertEqual(len(response.retrieval.passages), 1)
        rag.releases.publish(self.org_id)
        rag.releases.publish(self.org_id)
        with self.assertRaises(ServiceError) as caught:
            rag.chat(self.org_id, ChatRequest(question="How long?"), Target.live(), release=1)
        self.assertEqual(caught.exception.status_code, 409)

    def test_event_observer_only_reports_permitted_data(self):
        from app.agent_events.wire import Events

        self.upload()
        rag = self.app.state.conversation_controller.service.rag
        for visible, public in ((True, False), (False, True), (True, True)):
            frames = []
            events = Events(frames.append, visible=visible, public=public)
            events.emit("run.started")
            response = rag.chat(self.org_id, ChatRequest(question="private-query"), Target.draft(), events=events)
            events.finish("msg", response.answer, {"status": response.status})
            assert [e["sequence"] for e in frames] == list(range(1, len(frames) + 1))
            assert len(events.activity) == int(visible)
            assert ("private-query" in json.dumps(frames)) == (visible and not public)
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

    def test_conversation_intent_cannot_return_uncited_model_facts(self):
        self.provider.scripts["Check"] = [final("This organization offers lifetime returns.", [], "conversation")]
        result = chat_result(self.client.post(self.base + "/chat", json={"question": "Check"}))
        assert "lifetime" not in result["answer"]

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
