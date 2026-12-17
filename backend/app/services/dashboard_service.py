from datetime import datetime, timezone
from typing import Literal

from app.core.errors import VECTOR_ERRORS
from app.repositories.dashboard_repository import DashboardRepository
from app.repositories.vector_repository import VectorRepository
from app.schemas.dashboard import Dashboard, UsageSummary
from app.services.usage_service import UsageRecorder


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class DashboardService:
    def __init__(self, records: DashboardRepository, vectors: VectorRepository, usage: UsageRecorder):
        self.usage = usage
        self.records = records
        self.vectors = vectors

    def spend(self, org_id: str, days: Literal[7, 30]) -> UsageSummary:
        return self.usage.repository.summary(org_id, days, utc_now(), self.usage.prices.withdrawn)

    def summary(self, org_id: str, days: Literal[7, 30]) -> Dashboard:
        activity = self.records.activity(org_id, days, utc_now())
        # The SQL read is closed before contacting the vector service. An outage
        # here is independent of both the sharing switch and retained activity.
        try:
            number = self.vectors.live_number(org_id)
        except VECTOR_ERRORS:
            return Dashboard(**activity.model_dump(), live_release=None, release_status="unavailable")
        return Dashboard(**activity.model_dump(), live_release=number,
                         release_status="live" if number is not None else "none")
