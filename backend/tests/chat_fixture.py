"""Release comparison with real indexing, agent and Ragas, and synthetic model responses."""
from collections import Counter
from contextlib import contextmanager
from decimal import Decimal
from math import isclose
from types import SimpleNamespace
from unittest.mock import patch

from sqlalchemy import Engine, text

from dispatch_fixture import check_offers


@contextmanager
def simulated_judge(case):
    if case != "E4-D":
        yield
        return

    from ragas.llms.base import InstructorBaseRagasLLM
    from ragas.metrics.collections.context_precision.util import ContextPrecisionOutput

    attempts = []

    class Judge(InstructorBaseRagasLLM):
        client = SimpleNamespace(on=lambda *args: None)

        def generate(self, prompt, response_model):
            assert response_model is ContextPrecisionOutput
            days = (30, 45)[len(attempts)]
            assert f"Returns are accepted within {days} days." in str(prompt)
            attempts.append(days)
            return response_model(verdict=1, reason="The reviewed interval is in the passage.")

        async def agenerate(self, prompt, response_model):
            return self.generate(prompt, response_model)

    with patch("ragas.llms.llm_factory", side_effect=lambda *args, **kwargs: Judge()):
        yield
    assert attempts == [30, 45], attempts


def check_journey(engine: Engine, requests: list):
    with engine.connect() as db:
        org = db.scalar(text("select id from organizations where name='Workspace A'"))

        def scoped(query):
            return db.execute(text(query), {"org": org}).all()

        turns = scoped("select content, retrieval from messages where org_id=:org and role='assistant' order by position")
        assert [r["target"] for _, r in turns] == ["draft", "draft", "draft", "r1"]
        assert [answer for answer, _ in turns] == ["Seven days. [1]", "30 days. [1]", "45 days. [1]", "30 days. [1]"]
        visitors = scoped("""
            select release, answer, feedback, promoted_case_id from visitor_exchanges where org_id=:org
        """)
        assert len(visitors) == 6 and all(r == 1 and a == "30 days. [1]" for r, a, _, _ in visitors)
        promoted, = [row for row in visitors if row.promoted_case_id]
        assert promoted.feedback == "up"
        results = scoped("select case_id, status, data from evaluation_results where org_id=:org")
        assert len(results) == 2
        for identifier, status, data in results:
            days = 45 if identifier == promoted.promoted_case_id else 30
            assert data["execution"]["answer"] == f"{days} days. [1]"
            assert isclose(data["metrics"]["context_precision"]["value"], 1) and status == "completed"

    chats = [body for path, body in requests if path.endswith("/chat/completions")]
    offers = Counter(tuple(sorted(tool["function"]["name"] for tool in body["tools"])) for body in chats)
    assert offers == {("date_difference", "retrieve_knowledge"): 6, ("retrieve_knowledge",): 18}
    assert sum("Use the revised policy" in body["messages"][0]["content"] for body in chats) == 4


def check_activity(event, frames):
    if event["type"] == "tool.called":
        assert set(event["toolCall"]["input"]) <= {"label", "provider"}
    if event["type"] == "run.completed":
        data = event["content"][-1]["data"]
        turn = sum(kind == "run.completed" for _, kind in frames)
        if turn >= 4:
            assert "activity" not in data.get("retrieval", data)
        elif turn >= 2:
            item, = data["retrieval"]["activity"]
            assert item["name"] == ("retrieve_knowledge" if turn == 2 else "date_difference")
            assert item["status"] == "complete" and item["elapsed"] >= 0 and item["count"] == 1


def check_chat(engine: Engine, case: str, frames: list, requests: list):
    if case == "E4-D":
        check_journey(engine, requests)
    elif case == "E4-C":
        with engine.connect() as connection:
            org = connection.scalar(text("select id from organizations where name='Workspace A'"))
            attempts = connection.execute(text("""
                select parent_id, status, basis, amount from usage_attempts
                where org_id=:org and operation='answer'
            """), {"org": org}).all()
            assert len(attempts) == 9
            cancelled = {row.parent_id for row in attempts if row.status == "cancelled"}
            assert len(cancelled) == 2
            for parent in cancelled:
                assert {(r.status, r.basis, r.amount) for r in attempts if r.parent_id == parent} == {
                    ("completed", "reported", Decimal("0.003")), ("cancelled", "incomplete", None),
                }
            assert connection.scalar(text("select count(*) from chat_sessions")) == 1
            assert connection.scalar(text("select count(*) from messages")) == 4
            assert connection.scalars(text("select status from visitor_exchanges")).all() == ["answered"]
    elif case == "E4-B":
        with engine.connect() as connection:
            traces = connection.scalars(text(
                "select retrieval from messages where role='assistant' order by position"
            ))
            assert [(t["requested_target"], t["target"]) for t in traces] == [
                ("latest", "r1"), ("r1", "r1"), *([("draft", "draft")] * 4)
            ]
            assert connection.scalar(text("select count(*) from visitor_exchanges")) == 2
        assert [kind for _, kind in frames].count("tool.called") == 2
    elif case == "E4-A":
        check_offers(case, requests)
        with engine.connect() as connection:
            assert connection.scalar(text("select count(*) from documents")) == 0
            answers = connection.execute(text(
                "select retrieval, citations from messages where role='assistant' order by position"
            )).all()
            assert [trace["status"] for trace, _ in answers] == ["answered", "conversation", "no_answer"]
            assert [len(citations) for _, citations in answers] == [1, 0, 0]
            assert answers[0].citations[0]["kind"] == "tool"
