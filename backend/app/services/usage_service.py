"""Protect provider work from ambiguous delivery, without logging request details."""

import asyncio
import logging
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime, timezone
from time import perf_counter
from uuid import UUID, uuid4

from sqlalchemy.exc import SQLAlchemyError

from app.core.errors import ServiceError
from app.repositories.usage_repository import UsageRepository
from app.schemas.usage import Attempt, Channel, Charge, Operation, Outcome, Provider, Quantities
from app.services.usage_pricing import PriceBook

logger = logging.getLogger("uvicorn.error")


class UsageRecorder:
    def __init__(self, repository: UsageRepository, prices: PriceBook = PriceBook()):
        self.prices = prices
        self.repository = repository

    def _gap(self, org_id: str) -> None:
        # The DB exception can include URLs, parameters or credentials. Never emit its text.
        logger.warning("Usage coverage is incomplete. Check ledger storage.")
        try:
            self.repository.gap(org_id, datetime.now(timezone.utc))
        except SQLAlchemyError:
            logger.warning("Could not persist the usage coverage warning.")

    def start(self, org_id: str, attempt: Attempt) -> None:
        try:
            created = self.repository.begin(org_id, attempt)
        except SQLAlchemyError:
            self._gap(org_id)
            raise ServiceError(503, "Usage storage is unavailable. No request was sent.") from None
        if not created:
            raise ServiceError(409, "This request has already been recorded.")

    def finish(self, org_id: str, identifier: UUID, status: Outcome,
               quantities: Quantities, charge: Charge) -> bool:
        try:
            return self.repository.finish(org_id, identifier, status, quantities, charge)
        except SQLAlchemyError:
            # The committed pending record is evidence. Never trigger a provider retry here.
            self._gap(org_id)
            return False

    @contextmanager
    def within(self, org_id: str, channel: Channel) -> Iterator[None]:
        """Reuse the parent job or turn when an adapter is invoked as a subcall."""
        if _scope.get() is not None:
            current_scope(org_id)
            yield
        else:
            with self.scope(org_id, channel):
                yield

    @contextmanager
    def scope(self, org_id: str, channel: Channel, *, job_id: str | None = None,
              run_id: str | None = None, version: int | None = None) -> Iterator[None]:
        scope = Scope(self, org_id, channel, UUID(job_id) if job_id else None,
                      UUID(run_id) if run_id else None, version)
        token = _scope.set(scope)
        try:
            yield
        finally:
            _scope.reset(token)


@dataclass(frozen=True)
class Scope:
    recorder: UsageRecorder
    org_id: str
    channel: Channel
    job_id: UUID | None
    run_id: UUID | None
    version: int | None
    parent_id: UUID = field(default_factory=uuid4)


# Each task owns a binding. asyncio.to_thread copies it, unrelated executor threads do not.
_scope: ContextVar[Scope | None] = ContextVar("usage_scope", default=None)


def current_scope(org_id: str) -> Scope:
    scope = _scope.get()
    if scope is None or scope.org_id != org_id:
        raise ServiceError(503, "Usage tracking is unavailable. Try again.")
    return scope


@dataclass
class Dispatch:
    scope: Scope
    attempt: Attempt
    quantities: Quantities = Quantities()
    receipt: Charge | None = None
    status: Outcome = "completed"
    started: float = field(default_factory=perf_counter)

    def response(self, code: int) -> None:
        if code >= 400:
            self.status = "rejected" if code < 500 else "failed"

    def finish(self, error: BaseException | None) -> None:
        if isinstance(error, asyncio.CancelledError):
            self.status = "cancelled"
        elif error is not None and self.status == "completed":
            self.status = "failed" if self.attempt.provider in ("local", "qdrant") else "uncertain"
        counts = self.quantities.model_copy(update={"elapsed_ms": round((perf_counter() - self.started) * 1000)})
        recorder = self.scope.recorder
        charge = recorder.prices.price(self.attempt, counts, self.receipt)
        if self.status != "completed" and charge.basis != "reported":
            charge = Charge()
        recorder.finish(self.scope.org_id, self.attempt.id, self.status, counts, charge)


def start(scope: Scope, provider: Provider, operation: Operation, model: str | None = None) -> Dispatch:
    attempt = Attempt(parent_id=scope.parent_id, channel=scope.channel, job_id=scope.job_id,
                      run_id=scope.run_id, version=scope.version, provider=provider, operation=operation,
                      model=model, started_at=datetime.now(timezone.utc))
    scope.recorder.start(scope.org_id, attempt)
    return Dispatch(scope, attempt)


@contextmanager
def measure(provider: Provider, operation: Operation, *, scope: Scope | None = None,
            model: str | None = None) -> Iterator[Dispatch | None]:
    active = scope or _scope.get()
    if active is None:  # Standalone adapters outside the application service graph.
        yield None
        return
    dispatch = start(active, provider, operation, model)
    try:
        yield dispatch
    except BaseException as exc:
        dispatch.finish(exc)
        raise
    else:
        dispatch.finish(None)


@asynccontextmanager
async def measure_async(provider: Provider, operation: Operation, *, scope: Scope | None = None,
                        model: str | None = None) -> AsyncIterator[Dispatch | None]:
    active = scope or _scope.get()
    if active is None:
        yield None
        return
    dispatch = await asyncio.to_thread(start, active, provider, operation, model)
    try:
        yield dispatch
    except BaseException as exc:
        await asyncio.to_thread(dispatch.finish, exc)
        raise
    else:
        await asyncio.to_thread(dispatch.finish, None)
