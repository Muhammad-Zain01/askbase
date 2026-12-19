from datetime import datetime, timezone
from typing import Literal

from app.repositories.dashboard_repository import DashboardRepository
from app.schemas.dashboard import Dashboard, UsageSummary
from app.services.channel_service import ChannelService
from app.services.usage_service import UsageRecorder


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class DashboardService:
    def __init__(self, records: DashboardRepository, channels: ChannelService, usage: UsageRecorder):
        self.usage = usage
        self.records = records
        self.channels = channels

    def spend(self, org_id: str, days: Literal[7, 30]) -> UsageSummary:
        return self.usage.repository.summary(org_id, days, utc_now(), self.usage.prices.withdrawn)

    def summary(self, org_id: str, days: Literal[7, 30]) -> Dashboard:
        activity = self.records.activity(org_id, days, utc_now())
        serving = list(self.channels.serving(org_id))
        return Dashboard(**activity.model_dump(), published=bool(serving), serving=serving)
