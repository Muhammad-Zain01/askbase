from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, func, select

from app.models.visitor import VisitorExchange
from app.repositories.base import OrgRepository, row, utc_now


def cutoff(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


class VisitorRepository(OrgRepository):
    def record(self, org_id: str, release: int, question: str, answer: str, status: str, sources: list,
               *, previous_exchange_id: str | None = None) -> dict:
        exchange_id = uuid4().hex
        with self.write() as session:
            previous = self.find(session, VisitorExchange, org_id, previous_exchange_id) if previous_exchange_id else None
            conversation_id = previous.conversation_id if previous else exchange_id
            item = VisitorExchange(id=exchange_id, org_id=org_id, conversation_id=conversation_id,
                                   release=release, question=question, answer=answer,
                                   status=status, sources=sources, feedback=None, promoted_case_id=None,
                                   created_at=utc_now())
            session.add(item)
            session.flush()
            return row(item)

    def purge(self, org_id: str, retention_days: int) -> None:
        """Deletes the organization's exchanges older than its retention period."""
        with self.write() as session:
            session.execute(delete(VisitorExchange).where(VisitorExchange.org_id == org_id,
                                                          VisitorExchange.created_at < cutoff(retention_days)))

    def search(self, org_id: str, *, status: str | None, feedback: str | None, release: int | None,
             limit: int, offset: int) -> tuple[list[dict], int]:
        conditions = [VisitorExchange.org_id == org_id]
        if status:
            conditions.append(VisitorExchange.status == status)
        if feedback:
            conditions.append(VisitorExchange.feedback == feedback)
        if release is not None:
            conditions.append(VisitorExchange.release == release)
        with self.read() as session:
            total = session.scalar(select(func.count()).select_from(VisitorExchange).where(*conditions))
            items = session.scalars(select(VisitorExchange).where(*conditions)
                                    .order_by(VisitorExchange.created_at.desc(), VisitorExchange.id)
                                    .limit(limit).offset(offset))
            return [row(item) for item in items], total

    def get(self, org_id: str, exchange_id: str) -> dict:
        with self.read() as session:
            return row(self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found."))

    def conversation(self, org_id: str, exchange_id: str) -> list[dict]:
        with self.read() as session:
            exchange = self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.")
            items = session.scalars(select(VisitorExchange).where(
                VisitorExchange.org_id == org_id, VisitorExchange.conversation_id == exchange.conversation_id,
            ).order_by(VisitorExchange.created_at, VisitorExchange.id))
            return [row(item) for item in items]

    def set_feedback(self, org_id: str, exchange_id: str, value: str) -> None:
        with self.write() as session:
            self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.").feedback = value

    def set_promoted(self, org_id: str, exchange_id: str, case_id: str) -> None:
        with self.write() as session:
            self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.").promoted_case_id = case_id

    def releases(self, org_id: str) -> list[int]:
        """The releases that answered at least one visitor, newest first: the choices of the release filter."""
        with self.read() as session:
            return list(session.scalars(select(VisitorExchange.release).where(VisitorExchange.org_id == org_id)
                                        .distinct().order_by(VisitorExchange.release.desc())))
