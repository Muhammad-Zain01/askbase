"""Explicit opt-in only: about 20 paid calls. The key comes from the caller's shell and is never printed."""
import os
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock

import pytest

from app.core.providers import PROVIDERS
from app.schemas.model_roles import ChatModel
from app.services.evaluation_model import EvaluationModel
from app.services.usage_service import UsageRecorder
from judge_examples import EXAMPLES

REQUIRED = 18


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
            return evaluation.judge("live", model, example.asked, example.answer)

    with ThreadPoolExecutor(max_workers=4) as pool:
        judgements = list(pool.map(judge, EXAMPLES))
    wrong = [(example, judgement) for example, judgement in zip(EXAMPLES, judgements, strict=True)
             if judgement.verdict != example.verdict]
    for example, judgement in zip(EXAMPLES, judgements, strict=True):
        print(f"{example.verdict:6} {judgement.verdict:6} {example.name}: {judgement.reason}")

    assert len(EXAMPLES) - len(wrong) >= REQUIRED
    assert not [example.name for example, _ in wrong if example.wrong_number]
