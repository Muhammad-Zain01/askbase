"""Exact prices from explicit operator tariffs or a supported provider's own receipt."""

import json
from decimal import Decimal, InvalidOperation, localcontext
from hashlib import sha256
from pathlib import Path
from typing import Annotated

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.schemas.usage import Attempt, Charge, Operation, PriceUnit, Provider, PUBLIC_MODELS, Quantities

UnitPrice = Annotated[Decimal, Field(ge=0, max_digits=24, decimal_places=12, allow_inf_nan=False)]
MILLION = Decimal(1_000_000)


def reported_cost(provider: Provider, usage: object) -> Charge | None:
    """Use only numeric OpenRouter usage.cost from JSON parsed with parse_float=Decimal."""
    if provider != "openrouter" or not isinstance(usage, dict):
        return None
    cost = usage.get("cost")
    if type(cost) not in (int, Decimal):
        return None
    try:
        return Charge(basis="reported", amount=Decimal(cost), currency="credits",
                      source="provider", revision="usage.cost")
    except ValidationError:
        return None


class Rate(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    provider: Provider
    operation: Operation
    model: str | None = None
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    start: AwareDatetime
    end: AwareDatetime | None = None
    unit: PriceUnit
    price: UnitPrice
    cached: UnitPrice | None = None
    output: UnitPrice | None = None

    @property
    def revision(self) -> str:
        return sha256(self.model_dump_json().encode()).hexdigest()

    @model_validator(mode="after")
    def validate_terms(self):
        if self.end is not None and self.end <= self.start:
            raise ValueError("Invalid tariff interval.")
        if self.model is not None and self.model not in PUBLIC_MODELS:
            raise ValueError("Unsupported model tariff.")
        if self.unit != "million_tokens" and (self.cached is not None or self.output is not None):
            raise ValueError("Token subrates require token pricing.")
        if self.unit == "million_tokens" and self.output is None and not self.operation.startswith("embed_"):
            raise ValueError("Specify an output rate, including an explicit zero if appropriate.")
        return self

    def _bill(self, units: Quantities) -> Decimal | None:
        if self.unit == "request":
            return self.price
        if self.unit != "million_tokens":
            count = getattr(units, self.unit)
            return None if count is None else self.price * count

        inputs = units.input_tokens
        cached = 0 if self.cached is None else units.cached_tokens
        outputs = 0 if self.output is None else units.output_tokens
        if inputs is None or cached is None or outputs is None or cached > inputs:
            return None
        # Reasoning is already in outputs. A separate cache-write tariff is unsupported.
        if units.cache_write_tokens:
            return None
        return ((inputs - cached) * self.price + cached * (self.cached or 0) + outputs * (self.output or 0)) / MILLION

    def estimate(self, units: Quantities) -> Charge:
        free = not any((self.price, self.cached, self.output))
        with localcontext() as context:
            context.prec = 60
            amount = Decimal(0) if free else self._bill(units)
            if amount is None or amount >= Decimal(10) ** 20:
                return Charge()
            return Charge(basis="free" if free else "estimated", amount=amount,
                          unit=self.unit, effective_from=self.start, effective_to=self.end,
                          source="operator", revision=self.revision, currency=self.currency)


class PriceBook(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    rates: tuple[Rate, ...] = Field(default=(), max_length=1000)
    withdrawn: frozenset[Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]] = frozenset()

    @classmethod
    def load(cls, directory: Path) -> "PriceBook":
        try:
            data = (directory / "usage-rates.json").read_bytes()
            return cls.model_validate(json.loads(data, parse_float=Decimal))
        except FileNotFoundError:
            return cls()
        except (OSError, ValueError, InvalidOperation, RecursionError):
            raise ValueError("Check usage-rates.json for unreadable or invalid tariffs.") from None

    @model_validator(mode="after")
    def disjoint(self):
        previous = {}
        for rate in sorted(self.rates, key=lambda item: item.start):
            key = rate.provider, rate.model, rate.operation
            if key in previous and (previous[key] is None or previous[key] > rate.start):
                raise ValueError("Overlapping usage rates.")
            previous[key] = rate.end
        return self

    def price(self, attempt: Attempt, units: Quantities, receipt: Charge | None = None) -> Charge:
        if receipt and receipt.basis == "reported":
            return receipt
        for rate in self.rates:
            if (rate.provider == attempt.provider and rate.model == attempt.model and
                    rate.operation == attempt.operation and rate.start <= attempt.started_at and
                    (rate.end is None or attempt.started_at < rate.end)):
                return Charge() if rate.revision in self.withdrawn else rate.estimate(units)
        return Charge(basis="unpriced")
