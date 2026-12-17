from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, func, select

from app.core.errors import ServiceError

from app.models.channel import ChannelDelivery
from app.models.visitor import VisitorExchange
from app.repositories.base import OrgRepository, row, utc_now


def cutoff(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


class VisitorRepository(OrgRepository):
    def require_parent(self, org_id: str, identifier: str, retention_days: int) -> None:
        with self.read() as session:
            parent = self.find(session, VisitorExchange, org_id, identifier)
            if not parent or parent.status == "pending" or parent.created_at < cutoff(retention_days):
                raise ServiceError(400, "The previous response is unavailable.")

    def start(self, org_id: str, release: int, question: str, *, previous_exchange_id: str | None,
              retention_days: int, response_id: str | None = None, channel: str = "web",
              sender: str | None = None) -> tuple[str, list[dict]]:
        exchange_id = response_id or uuid4().hex
        with self.write() as session:
            previous = self.find(session, VisitorExchange, org_id, previous_exchange_id) if previous_exchange_id else None
            oldest = cutoff(retention_days)
            history = []
            parent_id, conversation_id = None, exchange_id
            # Follow the specified branch only. A known older ID cannot reveal later replies.
            for _ in range(4):
                if previous is None or previous.status == "pending" or previous.created_at < oldest:
                    break
                if parent_id is None:
                    parent_id, conversation_id = previous.id, previous.conversation_id
                if previous.conversation_id != conversation_id:
                    break
                history[:0] = [
                    {"role": "user", "content": previous.question},
                    {"role": "assistant", "content": previous.answer[:4000]},
                ]
                if not previous.previous_exchange_id:
                    break
                previous = self.find(session, VisitorExchange, org_id, previous.previous_exchange_id)
            if response_id and previous_exchange_id and parent_id is None:
                raise ServiceError(400, "The previous response is unavailable.")
            item = VisitorExchange(id=exchange_id, org_id=org_id, conversation_id=conversation_id,
                                   previous_exchange_id=parent_id, release=release, question=question, answer="",
                                   status="pending", sources=[], feedback=None, promoted_case_id=None,
                                   channel=channel, sender=sender, created_at=utc_now())
            session.add(item)
            return exchange_id, history

    def finish(self, org_id: str, exchange_id: str, answer: str, status: str, sources: list) -> None:
        with self.write() as session:
            item = self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.")
            item.answer, item.status, item.sources = answer, status, sources

    def discard_pending(self, org_id: str, exchange_id: str) -> None:
        with self.write() as session:
            session.execute(delete(VisitorExchange).where(
                VisitorExchange.org_id == org_id, VisitorExchange.id == exchange_id, VisitorExchange.status == "pending",
            ))

    def purge(self, org_id: str, retention_days: int) -> None:
        """Deletes the organization's exchanges, and the channel deliveries, older than its retention period."""
        expired = VisitorExchange.created_at < cutoff(retention_days)
        abandoned = (VisitorExchange.status == "pending") & (
            VisitorExchange.created_at < (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
        )
        conditions = (VisitorExchange.org_id == org_id, expired | abandoned)
        old_deliveries = (ChannelDelivery.org_id == org_id, ChannelDelivery.created_at < cutoff(retention_days))
        with self.read() as session:
            nothing = (session.scalar(select(VisitorExchange.id).where(*conditions).limit(1)) is None
                       and session.scalar(select(ChannelDelivery.id).where(*old_deliveries).limit(1)) is None)
        if nothing:
            return
        with self.write() as session:
            session.execute(delete(VisitorExchange).where(*conditions))
            session.execute(delete(ChannelDelivery).where(*old_deliveries))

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

    def conversations(self, org_id: str, *, limit: int, offset: int) -> tuple[list[dict], int]:
        exchange = VisitorExchange
        partition = exchange.conversation_id
        chronological = (exchange.created_at, exchange.id)
        ranked = select(
            partition.label("id"),
            func.first_value(exchange.question).over(partition_by=partition, order_by=chronological).label("title"),
            func.first_value(exchange.channel).over(partition_by=partition, order_by=chronological).label("channel"),
            func.max(exchange.created_at).over(partition_by=partition).label("last_activity_at"),
            func.count().over(partition_by=partition).label("exchange_count"),
            func.count().filter(exchange.feedback == "up").over(partition_by=partition).label("helpful_count"),
            func.count().filter(exchange.feedback == "down").over(partition_by=partition).label("unhelpful_count"),
            func.count().filter(exchange.status == "pending").over(partition_by=partition).label("pending_count"),
            func.row_number().over(partition_by=partition, order_by=chronological).label("position"),
        ).where(exchange.org_id == org_id).subquery()
        with self.read() as session:
            total = session.scalar(select(func.count(func.distinct(partition))).where(exchange.org_id == org_id))
            summaries = session.execute(select(
                ranked.c.id, ranked.c.title, ranked.c.channel, ranked.c.last_activity_at, ranked.c.exchange_count,
                ranked.c.helpful_count, ranked.c.unhelpful_count, ranked.c.pending_count,
            ).where(ranked.c.position == 1).order_by(ranked.c.last_activity_at.desc(), ranked.c.id)
              .limit(limit).offset(offset)).mappings()
            return [dict(summary) for summary in summaries], total

    def conversation(self, org_id: str, conversation_id: str) -> list[dict]:
        with self.read() as session:
            items = session.scalars(select(VisitorExchange).where(
                VisitorExchange.org_id == org_id, VisitorExchange.conversation_id == conversation_id,
            ).order_by(VisitorExchange.created_at, VisitorExchange.id))
            return [row(item) for item in items]

    def set_feedback(self, org_id: str, exchange_id: str, value: str) -> None:
        with self.write() as session:
            item = self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.")
            if item.status == "pending":
                raise ServiceError(409, "Wait for the answer before rating it.")
            item.feedback = value

    def releases(self, org_id: str) -> list[int]:
        """The releases that answered at least one visitor, newest first: the choices of the release filter."""
        with self.read() as session:
            return list(session.scalars(select(VisitorExchange.release).where(VisitorExchange.org_id == org_id)
                                        .distinct().order_by(VisitorExchange.release.desc())))
