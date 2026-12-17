from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.usage import Attempt, Charge, Quantities
from app.services.usage_pricing import PriceBook, Rate, reported_cost

NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)
MODEL = "openai/gpt-5-mini"
CALL = Attempt(provider="openai", operation="answer", model=MODEL, channel="evaluation", parent_id=uuid4(),
               started_at=NOW)
TOKENS = Quantities(input_tokens=1000, cached_tokens=200, output_tokens=300, reasoning_tokens=50)


def rate(**changes):
    return Rate.model_validate({
        "provider": "openai", "model": MODEL, "operation": "answer", "currency": "USD",
        "start": NOW, "unit": "million_tokens", "price": "2", "cached": "0.5", "output": "4",
        **changes,
    })


def test_cache_and_reasoning_are_subsets_and_receipts_replace_estimates():
    book = PriceBook(rates=[rate()])
    estimated = book.price(CALL, TOKENS)
    assert estimated.amount == Decimal("0.0029") and estimated.basis == "estimated"
    assert estimated.revision == book.rates[0].revision
    charge = Charge(basis="reported", source="provider", amount=Decimal("0.0030"), currency="USD", revision="v1")
    assert book.price(CALL, TOKENS, charge) == charge
    assert book.price(CALL, Quantities(input_tokens=100, output_tokens=1)).basis == "incomplete"
    assert book.price(CALL, Quantities()).amount is None
    assert PriceBook().price(CALL, TOKENS).basis == "unpriced"
    assert PriceBook(rates=[rate(cached=None)]).price(CALL, TOKENS).amount == Decimal("0.0032")


def test_version_and_currency_are_frozen_and_rates_do_not_overlap():
    cutoff = NOW + timedelta(days=1)
    old = rate(end=cutoff)
    new = rate(start=cutoff, currency="EUR", price="3")
    book = PriceBook(rates=[old, new])
    before = book.price(CALL, TOKENS)
    later = book.price(CALL.model_copy(update={"started_at": cutoff}), TOKENS)
    assert before.currency == "USD" and later.currency == "EUR" and before.revision != later.revision
    assert before.amount == Decimal("0.0029") and later.amount == Decimal("0.0037")
    assert book.price(CALL.model_copy(update={"started_at": NOW - timedelta(seconds=1)}), TOKENS).amount is None
    with pytest.raises(ValidationError):
        PriceBook(rates=[new, rate()])


def test_zero_tariff_and_subcent_prices_are_not_interchangeable():
    free = PriceBook(rates=[rate(price="0", cached="0", output="0")])
    assert free.price(CALL, Quantities()).basis == "free"
    tiny = PriceBook(rates=[rate(price="0.000000000001", cached=None, output="0")])
    cost = tiny.price(CALL, Quantities(input_tokens=1, output_tokens=0))
    assert cost.amount == Decimal("0.000000000000000001")
    assert cost.basis == "estimated"
    assert tiny.price(CALL, Quantities(input_tokens=0, output_tokens=0)).basis == "estimated"
    assert PriceBook(rates=[rate(price="0", output="0")]).price(CALL, TOKENS).amount == Decimal("0.0001")


@pytest.mark.parametrize("unit,expected", [("request", "0.1"), ("texts", "0.5"), ("pages", "0.2"), ("credits", "0.3")])
def test_non_token_prices(unit, expected):
    book = PriceBook(rates=[rate(price="0.1", unit=unit, cached=None, output=None)])
    assert book.price(CALL, Quantities(texts=5, pages=2, credits=3)).amount == Decimal(expected)
    if unit != "request":
        assert book.price(CALL, Quantities()).basis == "incomplete"


def test_invalid_tariffs_and_unverified_charges_are_not_trusted(tmp_path):
    for change in ({"end": NOW}, {"price": "-1"}, {"cached": "NaN"}, {"unit": "request"}, {"currency": "private"}):
        with pytest.raises(ValidationError):
            rate(**change)
    assert PriceBook.load(tmp_path).rates == ()
    path = tmp_path / "usage-rates.json"
    path.write_text('{"rates":[{"url":"private"}]}')
    with pytest.raises(ValueError, match="usage-rates") as caught:
        PriceBook.load(tmp_path)
    assert "private" not in str(caught.value)
    path.write_text(PriceBook(rates=[rate()]).model_dump_json())
    assert PriceBook.load(tmp_path).price(CALL, TOKENS).amount == Decimal("0.0029")
    assert reported_cost("openai", {"cost": "123"}) is None
    for bad in (None, {}, {"cost": True}, {"cost": "-1"}, {"cost": "0.5"}, {"cost": 1.5}):
        assert reported_cost("openrouter", bad) is None
    receipt = reported_cost("openrouter", {"cost": Decimal("0.0030")})
    assert receipt.currency == "credits" and receipt.amount == Decimal("0.0030")


def test_withdrawal_retains_original_and_stops_estimates():
    tariff = rate()
    before = PriceBook(rates=[tariff]).price(CALL, TOKENS)
    held = PriceBook(rates=[tariff], withdrawn=[tariff.revision])
    assert held.price(CALL, TOKENS).basis == "incomplete"
    assert before.amount == Decimal("0.0029")
    assert PriceBook(rates=[tariff]).price(CALL, Quantities(
        input_tokens=5, output_tokens=2, cached_tokens=1, cache_write_tokens=1,
    )).basis == "incomplete"


def test_round_once_across_small_amounts():
    book = PriceBook(rates=[rate()])
    amounts = [book.price(CALL, TOKENS).amount for _ in range(1000)]
    assert sum(amounts, Decimal(0)) == Decimal("2.9")
    assert sum(amounts, Decimal(0)).quantize(Decimal("0.01")) == Decimal("2.90")


def test_json_tariff_keeps_decimal_precision(tmp_path):
    path = tmp_path / "usage-rates.json"
    data = PriceBook(rates=[rate()]).model_dump_json()
    path.write_text(data.replace('"price":"2"', '"price":123456789012.123456789012'))
    assert PriceBook.load(tmp_path).rates[0].price == Decimal("123456789012.123456789012")
    path.write_text(data.replace('"price":"2"', '"price":false'))
    with pytest.raises(ValueError, match="usage-rates"):
        PriceBook.load(tmp_path)
