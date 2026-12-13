from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.services.evaluation_generation import GroundingReview, grounded_cases, question_generator
from app.services.retrieval_metrics import ranked_retrieval


def candidate(question, answer, *contexts):
    return SimpleNamespace(eval_sample=SimpleNamespace(user_input=question, reference=answer, reference_contexts=contexts))


def review(accepted, *quotes):
    return GroundingReview(accepted=accepted, evidence=[{"passage": number, "quote": quote} for number, quote in quotes])


def test_generator_prefers_single_passage_questions_and_keeps_available_multi_passage_candidates(monkeypatch):
    from ragas.testset import TestsetGenerator
    from ragas.testset.synthesizers.single_hop.specific import SingleHopSpecificQuerySynthesizer

    llm = Mock()
    single, multi = SingleHopSpecificQuerySynthesizer(llm=llm), object()
    monkeypatch.setattr("ragas.testset.synthesizers.default_query_distribution", lambda *args: [(single, 0.5), (multi, 0.5)])
    monkeypatch.setattr(TestsetGenerator, "generate", lambda self, size, query_distribution: query_distribution)
    weights = question_generator(llm, Mock()).generate(8)

    assert weights == [(single, 8 / 9), (multi, 1 / 9)]


def test_generation_rejects_unsupported_premises_and_verifies_every_reviewed_quote():
    text = "Invite your whole team. No per-seat pricing."
    quote = "No per-seat pricing."
    samples = [
        candidate("Are unlimited seats guaranteed?", "Yes.", text),
        candidate("What does the paid plan cost?", "$40.", text),
        candidate("Does pricing depend on team size?", "There is no per-seat pricing.", "<2-hop> " + text),
        candidate("Does pricing depend on team size?", "There is no per-seat pricing.", text),
    ]
    llm = Mock()
    llm.generate.side_effect = [review(False), review(True, (1, quote), (1, "$40")), review(True, (1, quote))]
    cases = grounded_cases(samples, [{"chunk": 8, "page": None, "text": text}], llm, 4)

    assert len(cases) == 1
    assert cases[0]["review_status"] == "pending"
    assert cases[0]["question"] == samples[2].eval_sample.user_input
    assert cases[0]["evidence"] == [{"text": quote, "page": None, "chunk": 8}]
    assert llm.generate.call_count == 3


def test_ranked_retrieval_uses_reviewed_grades_and_the_actual_cutoff():
    first = {"document_id": "doc", "page": None, "chunk": 1, "text": "First passage."}
    second = {"document_id": "doc", "page": None, "chunk": 2, "text": "Second passage."}
    case = {"evidence": [{**first, "relevance": 1}, {**second, "relevance": 2}]}
    retrieved = [{**first, "document_id": "other"}, first, second]

    result = ranked_retrieval(case, [first, second], retrieved, "doc", 2)
    assert result["recall_at_k"]["value"] == 0.5
    assert result["mrr_at_k"]["value"] == 0.5
    assert result["ndcg_at_k"]["value"] == pytest.approx(0.173765, abs=0.000001)
    assert result["ndcg_at_k"]["cutoff"] == 2

    ideal = ranked_retrieval(case, [first, second], [second, first], "doc", 2)
    assert all(metric["value"] == 1.0 for metric in ideal.values())
    missed = ranked_retrieval(case, [first, second], [], "doc", 2)
    assert all(metric["value"] == 0.0 for metric in missed.values())


def test_ranked_retrieval_marks_unreviewed_or_unmatched_labels_unavailable():
    passage = {"document_id": "doc", "page": None, "chunk": 1, "text": "First passage."}
    unreviewed = ranked_retrieval({"evidence": [passage]}, [passage], [passage], "doc", 5)
    unavailable = ranked_retrieval({"evidence": [{**passage, "relevance": 2}]}, [{**passage, "text": "Changed."}], [], "doc", 5)
    for result in (unreviewed, unavailable):
        assert all(metric["status"] == "not_applicable" and metric["value"] is None for metric in result.values())
