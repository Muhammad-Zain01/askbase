from typing import get_args

import pytest
from pydantic import ValidationError

from app.models.tools import WEB_FIELDS
from app.schemas.usage import Operation, Quantities, model_usage


def test_provider_fields_are_projected_and_overlap_is_preserved():
    counts = model_usage({
        "prompt_tokens": 1000, "completion_tokens": 300, "total_tokens": 1300,
        "prompt_tokens_details": {"cached_tokens": 200, "cache_write_tokens": 15},
        "completion_tokens_details": {"reasoning_tokens": 80}, "prompt": "private",
    })
    assert counts.model_dump(exclude_none=True) == {
        "input_tokens": 1000, "cached_tokens": 200, "cache_write_tokens": 15,
        "output_tokens": 300, "reasoning_tokens": 80,
    }


def test_embedding_batch_counts_inputs_separately_from_tokens():
    assert model_usage({"prompt_tokens": 10, "total_tokens": 10}, texts=4) == Quantities(input_tokens=10, texts=4)
    assert model_usage({}, texts=4) == Quantities(texts=4)
    assert model_usage({"prompt_tokens": 0}).input_tokens == 0


@pytest.mark.parametrize("value", [None, {}, "private", {"total_tokens": 8}, {"prompt_tokens": True},
                                     {"prompt_tokens": 1.1}, {"prompt_tokens": -1}, {"completion_tokens": 2**64}])
def test_missing_or_invalid_usage_is_unknown(value):
    assert model_usage(value) == Quantities()


def test_inconsistent_subcounts_cannot_create_negative_usage():
    result = model_usage({
        "prompt_tokens": 5, "prompt_tokens_details": {"cached_tokens": 6},
        "completion_tokens": 3, "completion_tokens_details": {"reasoning_tokens": 4},
    })
    assert result == Quantities(input_tokens=5, output_tokens=3)


def test_closed_units_and_web_inventory():
    assert set(WEB_FIELDS) <= set(get_args(Operation))
    for data in ({"url": "private"}, {"pages": False}, {"credits": -1}, {"elapsed_ms": "9"}):
        with pytest.raises(ValidationError):
            Quantities.model_validate(data)


def test_web_units_do_not_charge_repeated_cumulative_polls():
    from app.schemas.usage import web_usage

    payload = {"data": {"web": [{}, {}]}, "creditsUsed": 3, "private": "sentinel"}
    assert web_usage("search_web", payload) == Quantities(pages=2, credits=3)
    assert web_usage("poll", payload) == Quantities()
    assert web_usage("cancel", payload) == Quantities()
    assert web_usage("scraper", {"markdown": {"success": False}}).pages is None
