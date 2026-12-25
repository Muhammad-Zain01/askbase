"""Read-only activity projection. Never fetch visitor messages or assistant instructions."""
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import distinct, func, select, tuple_

from app.models.assistant import Assistant
from app.models.organization import Organization
from app.models.visitor import VisitorExchange
from app.repositories.base import OrgRepository
from app.schemas.dashboard import Activity, DailyActivity

DAY = timedelta(days=1)


class DashboardRepository(OrgRepository):
    def activity(self, org_id: str, days: Literal[7, 30], now: datetime) -> Activity:
        start = now.replace(hour=0, minute=0, second=0, microsecond=0) - (days - 1) * DAY
        with self.read() as session:
            created, retention = session.execute(
                select(Organization.created_at, Assistant.history_retention_days)
                .join(Assistant, Assistant.org_id == Organization.id)
                .where(Organization.id == org_id)
            ).one()
            effective = max(start, datetime.fromisoformat(created), now - retention * DAY)
            rows = session.execute(activity_query(org_id, effective, now)).all()

        counts = {item.day: item for item in rows}
        total = counts.pop(None)
        daily = []
        for index in range(days):
            at = start + index * DAY
            item = counts.get(at.date().isoformat())
            if at + DAY <= effective:
                daily.append(DailyActivity(day=at.date(), coverage="unavailable",
                                           answered=None, conversation=None, no_answer=None,
                                           conversations=None, up=None, down=None))
            else:
                daily.append(DailyActivity(
                    day=at.date(), coverage="partial" if at < effective or at + DAY > now else "full",
                    answered=item.answered if item else 0, conversation=item.conversation if item else 0,
                    no_answer=item.no_answer if item else 0, conversations=item.threads if item else 0,
                    up=item.up if item else 0, down=item.down if item else 0,
                ))
        return Activity(
            days=days, requested_from=start, effective_from=effective, computed_at=now,
            active_conversations=total.threads, completed=total.completed, unanswered=total.no_answer,
            up=total.up, down=total.down, daily=daily,
        )


def activity_query(org_id: str, start: datetime, end: datetime):
    # created_at is UTC ISO text. Keep the range predicate on the indexed column.
    exchange = VisitorExchange
    day = func.substr(exchange.created_at, 1, 10)
    # The empty grouping set counts distinct threads across all days, including
    # the zero-row case. Summing per-day thread counts would count returns twice.
    return select(
        day.label("day"),
        func.count(distinct(exchange.conversation_id)).label("threads"),
        func.count().label("completed"),
        func.count().filter(exchange.status == "answered").label("answered"),
        func.count().filter(exchange.status == "conversation").label("conversation"),
        func.count().filter(exchange.status == "no_answer").label("no_answer"),
        func.count().filter(exchange.feedback == "up").label("up"),
        func.count().filter(exchange.feedback == "down").label("down"),
    ).where(
        exchange.org_id == org_id, exchange.status != "pending",
        exchange.created_at.between(start.isoformat(), end.isoformat()),
    ).group_by(func.grouping_sets(tuple_(day), tuple_()))
