from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, NonNegativeInt, field_serializer


class DailyActivity(BaseModel):
    day: date
    coverage: Literal["full", "partial", "unavailable"]
    answered: NonNegativeInt | None
    conversation: NonNegativeInt | None
    no_answer: NonNegativeInt | None


class Activity(BaseModel):
    days: Literal[7, 30]
    timezone: Literal["UTC"] = "UTC"
    requested_from: datetime
    effective_from: datetime
    computed_at: datetime
    active_conversations: NonNegativeInt
    completed: NonNegativeInt
    unanswered: NonNegativeInt
    up: NonNegativeInt
    down: NonNegativeInt
    daily: list[DailyActivity]
    published: bool


class Dashboard(Activity):
    # The release Web chat serves, or None before the first publication, and whether it is pinned.
    release: NonNegativeInt | None
    pinned: bool


class Spend(BaseModel):
    currency: str = Field(pattern=r"^(?:[A-Z]{3}|credits)$")
    reported: Decimal | None = None
    estimated: Decimal | None = None

    @field_serializer("reported", "estimated")
    def fixed(self, value: Decimal | None) -> str | None:
        return format(value, "f") if value is not None else None


class UsageBucket(BaseModel):
    label: str
    attempts: NonNegativeInt = 0
    local: NonNegativeInt = 0
    reported: NonNegativeInt = 0
    estimated: NonNegativeInt = 0
    free: NonNegativeInt = 0
    unpriced: NonNegativeInt = 0
    incomplete: NonNegativeInt = 0
    withdrawn: NonNegativeInt = 0
    uncertain: NonNegativeInt = 0
    amounts: list[Spend] = Field(default_factory=list)


class UsageSummary(BaseModel):
    days: Literal[7, 30]
    timezone: Literal["UTC"] = "UTC"
    requested_from: datetime
    tracking_since: datetime
    computed_at: datetime
    gap: bool
    partial: bool
    total: UsageBucket
    daily: list[UsageBucket]
    operations: list[UsageBucket]
    providers: list[UsageBucket]
    models: list[UsageBucket]
    channels: list[UsageBucket]
