from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from app.models.channel import ToolWrite
from app.repositories.base import OrgRepository, utc_now


class ToolWriteRepository(OrgRepository):
    """Changes sent while answering a channel message, recorded before they leave. A second attempt at the message
    reads them, so a change that may have been made is never sent again."""

    def begin(self, org_id: str, delivery_id: str, key: str) -> bool:
        """Records that a change is about to be sent. False when an earlier one was made or its outcome is unknown.
        One the service refused may be sent again. One statement, so two callers can never both begin."""
        now = utc_now()
        statement = insert(ToolWrite).values(
            org_id=org_id, delivery_id=delivery_id, key=key, status="started", created_at=now, updated_at=now)
        statement = statement.on_conflict_do_update(
            index_elements=[ToolWrite.delivery_id, ToolWrite.key], set_={"status": "started", "updated_at": now},
            where=(ToolWrite.org_id == org_id) & (ToolWrite.status == "failed"),
        ).returning(ToolWrite.key)
        with self.write() as session:
            return session.scalar(statement) is not None

    def finish(self, org_id: str, delivery_id: str, key: str, *, made: bool) -> None:
        with self.write() as session:
            session.execute(update(ToolWrite).where(
                ToolWrite.org_id == org_id, ToolWrite.delivery_id == delivery_id, ToolWrite.key == key,
                ToolWrite.status == "started",
            ).values(status="done" if made else "failed", updated_at=utc_now()))

    def statuses(self, org_id: str, delivery_id: str) -> set[str]:
        with self.read() as session:
            return set(session.scalars(select(ToolWrite.status).where(
                ToolWrite.org_id == org_id, ToolWrite.delivery_id == delivery_id)))
