"""Each write commits independently of provider work and application transactions."""

from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from sqlalchemy import Row, and_, case, delete, func, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert

from app.models.usage import UsageAttempt, UsageCoverage
from app.repositories.base import OrgRepository
from app.schemas.dashboard import Spend, UsageBucket, UsageSummary
from app.schemas.usage import PUBLIC_MODELS, Attempt, Charge, Outcome, Quantities

RETENTION = timedelta(days=90)
STALE_AFTER = timedelta(minutes=30)


class UsageRepository(OrgRepository):
    def begin(self, org_id: str, attempt: Attempt) -> bool:
        statement = insert(UsageAttempt).values(
            org_id=org_id, **attempt.model_dump(), status="pending", quantities={}, basis="incomplete",
        ).on_conflict_do_nothing().returning(UsageAttempt.id)
        with self.write() as db:
            return db.scalar(statement) is not None

    def get(self, org_id: str, identifier: UUID) -> UsageAttempt | None:
        with self.read() as db:
            return db.get(UsageAttempt, (org_id, identifier))

    def finish(self, org_id: str, identifier: UUID, status: Outcome,
               quantities: Quantities, charge: Charge) -> bool:
        # Conditional update under PostgreSQL's row lock. A receipt may arrive after a
        # cancellation. It changes the price without turning the cancelled turn into a success.
        record = UsageAttempt
        open_attempt = record.status.in_(("pending", "uncertain"))
        improve = record.basis.in_(("incomplete", "unpriced"))
        if charge.basis == "reported":
            improve = record.basis != "reported"
        elif charge.basis in ("unpriced", "incomplete"):
            improve = record.basis == "incomplete" if charge.basis == "unpriced" else False
        prices = {
            name: case((improve, value), else_=getattr(record, name))
            for name, value in charge.model_dump().items()
        }
        values = quantities.model_dump(exclude_none=True)
        statement = update(record).where(
            record.org_id == org_id, record.id == identifier,
            or_(record.status == "pending", and_(record.status == "uncertain", status != "uncertain"), improve),
        ).values(
            status=case((open_attempt, status), else_=record.status),
            quantities=record.quantities.op("||")(values),
            **prices,
        ).returning(record.id)
        with self.write() as db:
            return db.scalar(statement.execution_options(synchronize_session=False)) is not None

    def gap(self, org_id: str, now: datetime) -> None:
        with self.write() as db:
            db.execute(update(UsageCoverage).where(UsageCoverage.org_id == org_id)
                       .values(gap_at=func.greatest(UsageCoverage.gap_at, now)))

    def maintain(self, org_id: str, now: datetime) -> tuple[int, int]:
        record = UsageAttempt
        with self.write() as db:
            purged = db.execute(delete(record).where(
                record.org_id == org_id, record.started_at < now - RETENTION,
            ))
            recovered = db.execute(update(record).where(
                record.org_id == org_id, record.status == "pending", record.started_at < now - STALE_AFTER,
            ).values(status="uncertain"))
            return recovered.rowcount, purged.rowcount

    def summary(self, org_id: str, days: Literal[7, 30], now: datetime, withdrawn: frozenset[str]) -> UsageSummary:
        start = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days - 1)
        with self.read() as db:
            coverage = db.get(UsageCoverage, org_id)
            groups = db.execute(summary_query(org_id, start, now, withdrawn)).all()
        # Every row comes from the same SQL snapshot, including the period total.
        daily = {(start + timedelta(days=i)).date().isoformat(): [] for i in range(days)}
        buckets = {"day": daily, "operation": {}, "provider": {}, "model": {}, "channel": {}, "total": {"Total": []}}
        for row in groups:
            for dimension in ("day", "operation", "provider", "model", "channel", "total"):
                label = "Total" if dimension == "total" else getattr(row, dimension)
                if label is not None:
                    buckets[dimension].setdefault(label, []).append(row)
                    break

        def series(dimension: str) -> list[UsageBucket]:
            return [bucket(label, values) for label, values in sorted(buckets[dimension].items())]

        total = series("total")[0]
        gap = coverage.gap_at is not None and coverage.gap_at >= start
        return UsageSummary(
            days=days, requested_from=start, tracking_since=coverage.started_at.astimezone(timezone.utc), computed_at=now, gap=gap,
            partial=bool(gap or coverage.started_at > start or total.unpriced or total.withdrawn
                         or total.incomplete or total.uncertain),
            total=total, daily=series("day"), providers=series("provider"), models=series("model"),
            operations=series("operation"), channels=series("channel"),
        )


def summary_query(org_id: str, start: datetime, now: datetime, withdrawn: frozenset[str]):
    record = UsageAttempt
    day = func.to_char(func.timezone("UTC", record.started_at), "YYYY-MM-DD").label("day")
    # Only catalog labels may leave the ledger. Group private and retired identifiers together.
    model = case((record.model.is_(None), "No model"), (record.model.in_(PUBLIC_MODELS), record.model),
                 else_="Other models").label("model")
    missing_price = and_(record.basis.in_(("reported", "estimated", "free")),
                         or_(record.amount.is_(None), record.currency.is_(None),
                             ~record.currency.regexp_match(r"^([A-Z]{3}|credits)$")))
    basis = case(
        (missing_price, "incomplete"),
        (and_(record.source == "operator", record.revision.in_(withdrawn)), "withdrawn"),
        else_=record.basis,
    ).label("price_basis")
    dimensions = (day, record.operation, record.provider, model, record.channel)
    return select(
        *dimensions, basis, record.currency, func.count().label("attempts"),
        func.count().filter(record.provider.in_(("local", "qdrant"))).label("local"),
        func.count().filter(record.status.in_(("pending", "uncertain", "cancelled"))).label("uncertain"),
        func.sum(record.amount).label("amount"),
    ).where(record.org_id == org_id, record.started_at.between(start, now)).group_by(
        basis, record.currency, func.grouping_sets(*(tuple_(column) for column in dimensions), tuple_())
    )


def bucket(label: str, rows: list[Row]) -> UsageBucket:
    counts = Counter()
    amounts = {}
    for row in rows:
        counts["attempts"] += row.attempts
        counts["local"] += row.local
        counts["uncertain"] += row.uncertain
        counts[row.price_basis] += row.attempts
        if row.price_basis in ("reported", "estimated"):
            amounts.setdefault(row.currency, {})[row.price_basis] = row.amount
    return UsageBucket(label=label, **counts, amounts=[
        Spend(currency=currency, **values) for currency, values in sorted(amounts.items())
    ])
