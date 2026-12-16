from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, NonNegativeInt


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
    release_status: Literal["live", "none", "unavailable"]
    live_release: NonNegativeInt | None
