"""Explicit opt-in only: about 30 paid calls. The key comes from the caller's shell and is never printed."""
import os
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock

import pytest

from app.core.providers import PROVIDERS
from app.schemas.evaluation import ToolCheck
from app.schemas.model_roles import ChatModel
from app.services.evaluation_model import EvaluationModel
from app.services.evaluation_verdict import grade
from app.services.usage_service import UsageRecorder
from judge_examples import EXAMPLES

REQUIRED = 28


def live_judge():
    if os.getenv("ASKBASE_TEST_LIVE_JUDGE") != "1":
        pytest.skip("Live judge tests require explicit opt-in")
    key = os.getenv("JUDGE_TEST_API_KEY")
    if not key:
        pytest.fail("Missing judge test credential", pytrace=False)
    providers = Mock()
    providers.options = lambda org_id, provider, **options: dict(api_key=key, base_url=PROVIDERS[provider].url, **options)
    recorder = UsageRecorder(Mock(begin=Mock(return_value=True)))
    model = ChatModel.resolve(os.getenv("JUDGE_TEST_PROVIDER", "openrouter"), os.getenv("JUDGE_TEST_MODEL"))
    return EvaluationModel(providers), recorder, model


def test_the_judge_agrees_with_a_person():
    evaluation, recorder, model = live_judge()

    def judge(example):
        with recorder.scope("live", "evaluation"):
            found = evaluation.judge("live", model, example.asked, example.tested)
        return grade(example.asked, example.tested, found, ToolCheck(), [])

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(judge, EXAMPLES))
    wrong = [example for example, result in zip(EXAMPLES, results, strict=True) if result.verdict != example.verdict]
    for example, result in zip(EXAMPLES, results, strict=True):
        print(f"{example.verdict:6} {result.verdict:6} {example.name}: {result.summary} {result.gap}")

    assert len(EXAMPLES) - len(wrong) >= REQUIRED
    assert not [example.name for example in wrong if example.wrong_number]
    assert not [example.name for example, result in zip(EXAMPLES, results, strict=True)
                if example.made_up is not None and bool(result.gap.made_up) != example.made_up]
