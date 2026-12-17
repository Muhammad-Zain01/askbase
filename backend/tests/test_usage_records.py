from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import select, text

from app.models.usage import UsageAttempt, UsageCoverage
from app.repositories.usage_repository import UsageRepository
from app.schemas.usage import Attempt, Charge, Quantities
from tests.postgres import test_schema as isolated_schema

NOW = datetime(2026, 11, 1, tzinfo=timezone.utc)
REPORTED = Charge(basis="reported", source="provider", revision="v1", amount=Decimal("0.0030"), currency="USD")


def sample(**changes):
    return Attempt(channel="draft", operation="answer", provider="openai", parent_id=uuid4(),
                   started_at=NOW, **changes)


@pytest.fixture()
def repo():
    with isolated_schema() as engine:
        with engine.begin() as db:
            for org in ("a", "b"):
                db.execute(text("insert into organizations (id,name,created_at,updated_at) values (:o,:o,'now','now')"),
                           {"o": org})
                db.execute(UsageCoverage.__table__.insert().values(org_id=org, started_at=NOW))
        yield UsageRepository(engine)


def test_duplicate_finalizers_and_independent_retries(repo):
    attempt = sample()
    assert repo.begin("a", attempt)
    assert not repo.begin("a", attempt)
    barrier = Barrier(2)

    def complete():
        barrier.wait(timeout=5)
        return repo.finish("a", attempt.id, "completed", Quantities(input_tokens=8), REPORTED)

    with ThreadPoolExecutor(2) as pool:
        calls = [pool.submit(complete) for _ in range(2)]
    assert sorted(f.result() for f in calls) == [False, True]
    assert not repo.finish("a", attempt.id, "failed", Quantities(), Charge())
    retry = attempt.model_copy(update={"id": uuid4()})
    assert repo.begin("a", retry)
    assert repo.finish("a", retry.id, "rejected", Quantities(), REPORTED)
    with repo.read() as db:
        costs = db.scalars(select(UsageAttempt.amount).where(UsageAttempt.org_id == "a")).all()
    assert costs == [Decimal("0.003")] * 2


def test_crash_recovery_and_late_receipt_cannot_cross_tenants(repo):
    attempt = sample()
    assert repo.begin("a", attempt)
    assert repo.get("b", attempt.id) is None
    assert not repo.finish("b", attempt.id, "completed", Quantities(), REPORTED)
    assert repo.maintain("b", NOW + timedelta(hours=1)) == (0, 0)
    assert repo.get("a", attempt.id).status == "pending"
    assert repo.maintain("a", NOW + timedelta(hours=1)) == (1, 0)
    assert repo.get("a", attempt.id).status == "uncertain"
    assert repo.finish("a", attempt.id, "cancelled", Quantities(), Charge())
    assert repo.finish("a", attempt.id, "completed", Quantities(input_tokens=3), REPORTED)
    saved = repo.get("a", attempt.id)
    assert saved.status == "cancelled" and saved.amount == REPORTED.amount
    assert not repo.finish("a", attempt.id, "cancelled", Quantities(), Charge())
    assert repo.get("a", attempt.id).amount == REPORTED.amount


def test_retention_and_delete_follow_the_owner(repo):
    attempt = sample()
    for org in ("a", "b"):
        assert repo.begin(org, attempt)
        assert repo.finish(org, attempt.id, "completed", Quantities(), REPORTED)
    assert repo.maintain("a", NOW + timedelta(days=91)) == (0, 1)
    assert repo.get("a", attempt.id) is None
    assert repo.get("b", attempt.id).basis == "reported"
    with repo.write() as db:
        db.execute(text("delete from organizations where id='b'"))
    assert repo.get("b", attempt.id) is None
    with repo.read() as db:
        assert db.get(UsageCoverage, "b") is None
        assert db.get(UsageCoverage, "a").started_at == NOW


def test_populated_upgrade_does_not_invent_attempts():
    with isolated_schema(initialize=False) as engine, engine.begin() as db:
        config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        config.attributes["connection"] = db
        command.upgrade(config, "pg_0003")
        db.exec_driver_sql("insert into organizations (id,name,created_at,updated_at) values "
                           "('a','A','now','now'),('b','B','now','now')")
        for _ in range(2):
            command.upgrade(config, "pg_0004")
            assert set(db.scalars(select(UsageCoverage.org_id))) == {"a", "b"}
            assert not db.scalars(select(UsageAttempt.id)).all()
            command.downgrade(config, "pg_0003")
            assert db.scalar(text("select count(*) from organizations")) == 2


def test_failed_finalization_is_visible_and_reconciles_without_replacing_units(repo, caplog, monkeypatch):
    from sqlalchemy.exc import OperationalError

    from app.services.usage_service import UsageRecorder

    marker = "private-provider-sentinel"
    attempt = sample(model=marker)
    recorder = UsageRecorder(repo)
    recorder.start("a", attempt)
    with monkeypatch.context() as failure:
        def unavailable(*args):
            raise OperationalError(marker, {}, RuntimeError(marker))

        failure.setattr(repo, "finish", unavailable)
        assert not recorder.finish("a", attempt.id, "completed", Quantities(input_tokens=5), REPORTED)
    assert "incomplete" in caplog.text and marker not in caplog.text
    assert repo.get("a", attempt.id).status == "pending"
    repo.maintain("a", NOW + timedelta(hours=2))
    assert recorder.finish("a", attempt.id, "completed", Quantities(input_tokens=5), Charge(basis="unpriced"))
    assert recorder.finish("a", attempt.id, "completed", Quantities(output_tokens=4), REPORTED)
    assert not recorder.finish("a", attempt.id, "completed", Quantities(output_tokens=4), REPORTED)
    saved = repo.get("a", attempt.id)
    assert saved.quantities == {"input_tokens": 5, "output_tokens": 4}
    assert saved.basis == "reported" and saved.amount == REPORTED.amount
    with repo.read() as db:
        assert marker not in db.scalar(text("select row_to_json(a)::text from usage_attempts a where org_id='a'"))
        assert db.get(UsageCoverage, "a").gap_at is not None
        assert db.get(UsageCoverage, "b").gap_at is None


def test_unavailable_recorder_stops_dispatch_and_duplicate_start_is_rejected(repo, caplog, monkeypatch):
    from sqlalchemy.exc import OperationalError

    from app.core.errors import ServiceError
    from app.services.usage_service import UsageRecorder

    recorder = UsageRecorder(repo)
    attempt = sample()
    recorder.start("a", attempt)
    with pytest.raises(ServiceError) as duplicate:
        recorder.start("a", attempt)
    assert duplicate.value.status_code == 409

    def unavailable(*args):
        raise OperationalError("private", {}, RuntimeError("private"))

    monkeypatch.setattr(repo, "begin", unavailable)
    monkeypatch.setattr(repo, "gap", unavailable)
    with pytest.raises(ServiceError) as blocked:
        recorder.start("a", sample())
    assert blocked.value.status_code == 503 and "private" not in caplog.text


def test_estimate_records_interval_and_late_receipt_replaces_it_once(repo):
    from app.services.usage_pricing import PriceBook, Rate

    attempt = sample(model="openai/gpt-5-mini")
    book = PriceBook(rates=[Rate(provider=attempt.provider, operation=attempt.operation, model=attempt.model,
                                 unit="million_tokens", currency="USD", price="2", cached="0.5", output="4",
                                 start=NOW, end=NOW + timedelta(days=1))])
    counts = Quantities(input_tokens=1000, cached_tokens=200, output_tokens=300)
    estimate = book.price(attempt, counts)
    assert repo.begin("a", attempt)
    assert repo.finish("a", attempt.id, "completed", counts, estimate)
    stored = repo.get("a", attempt.id)
    assert stored.amount == Decimal("0.0029") and stored.unit == "million_tokens"
    assert stored.effective_from == NOW and stored.effective_to == NOW + timedelta(days=1)
    assert stored.revision == book.rates[0].revision
    assert repo.finish("a", attempt.id, "completed", Quantities(), REPORTED)
    assert not repo.finish("a", attempt.id, "completed", counts, estimate)
    receipt = repo.get("a", attempt.id)
    assert receipt.amount == Decimal("0.003") and receipt.basis == "reported"
    assert receipt.unit is None and receipt.quantities["input_tokens"] == 1000


def test_exact_subtotals_across_currencies_and_unpriced_gaps(repo):
    from sqlalchemy import func
    from app.services.usage_pricing import PriceBook, Rate

    cutoff = NOW + timedelta(days=1)
    terms = dict(provider="openai", operation="answer", model="openai/gpt-5-mini",
                 unit="million_tokens", price="2", cached="0.5", output="4")
    book = PriceBook(rates=[Rate(**terms, start=NOW, end=cutoff, currency="USD"),
                            Rate(**terms, start=cutoff, currency="EUR")])
    units = Quantities(input_tokens=1000, cached_tokens=200, output_tokens=300)
    for day in (-1, 0, 0, 1):
        call = sample(model=terms["model"]).model_copy(update={"started_at": NOW + timedelta(days=day)})
        assert repo.begin("a", call)
        assert repo.finish("a", call.id, "completed", units, book.price(call, units))
    with repo.read() as db:
        totals = db.execute(select(UsageAttempt.currency, func.sum(UsageAttempt.amount))
                            .where(UsageAttempt.org_id == "a").group_by(UsageAttempt.currency))
        assert dict(totals.all()) == {"USD": Decimal("0.0058"), "EUR": Decimal("0.0029"), None: None}
