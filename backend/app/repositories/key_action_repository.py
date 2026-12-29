from collections.abc import Sequence
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, func, select, update

from app.models.channel import KeyAction
from app.repositories.base import OrgRepository, row, utc_now

# Enough to recognize what was changed. An address can be much longer.
MAX_TARGET = 300


def days_ago(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


class KeyActionRepository(OrgRepository):
    """The record of what each workspace key changed. It names the thing that was changed and never its text."""

    def __init__(self, engine, keep_days: int):
        super().__init__(engine)
        self.keep_days = keep_days

    def start(self, org_id: str, key_id: str, tool: str, target: str) -> str:
        """Written before the change is made. A row that stays "started" means that nobody knows how it ended."""
        action = KeyAction(id=uuid4().hex, org_id=org_id, key_id=key_id, tool=tool, target=target[:MAX_TARGET],
                           status="started", created_at=utc_now())
        with self.write() as session:
            session.add(action)
            session.flush()
            return action.id

    def finish(self, org_id: str, action_id: str, status: str, target: str | None = None) -> None:
        values = {"target": target[:MAX_TARGET]} if target else {}
        with self.write() as session:
            session.execute(update(KeyAction).where(
                KeyAction.org_id == org_id, KeyAction.id == action_id, KeyAction.status == "started",
            ).values(status=status, finished_at=utc_now(), **values))

    def today(self, org_id: str, key_id: str, tool: str) -> int:
        """How often the key did this in the last day, with what it is doing now and without what failed."""
        with self.read() as session:
            return session.scalar(select(func.count()).select_from(KeyAction).where(
                KeyAction.org_id == org_id, KeyAction.key_id == key_id, KeyAction.created_at > days_ago(1),
                KeyAction.tool == tool, KeyAction.status != "failed"))

    def list(self, org_id: str, key_id: str, limit: int) -> Sequence[dict]:
        with self.read() as session:
            return [row(item) for item in session.scalars(select(KeyAction).where(
                KeyAction.org_id == org_id, KeyAction.key_id == key_id,
            ).order_by(KeyAction.created_at.desc(), KeyAction.id).limit(limit))]

    def purge(self, org_id: str) -> None:
        with self.write() as session:
            session.execute(delete(KeyAction).where(KeyAction.org_id == org_id, KeyAction.created_at < days_ago(self.keep_days)))
