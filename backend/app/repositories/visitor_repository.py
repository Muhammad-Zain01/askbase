from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, func, select

from app.core.errors import ServiceError

from app.models.channel import ApiKey, Channel, ChannelDelivery
from app.models.visitor import VisitorExchange
from app.repositories.base import OrgRepository, row, utc_now


def named(session, org_id: str, items: list[dict]) -> list[dict]:
    """Adds the names of each exchange's channel and API key, or None once they are gone."""
    ids = {item["channel_id"] for item in items if item["channel_id"]}
    names = {channel_id: name for channel_id, name in session.execute(select(Channel.id, Channel.name).where(
        Channel.org_id == org_id, Channel.id.in_(ids)))} if ids else {}
    ids = {item["key_id"] for item in items if item.get("key_id")}
    keys = {key_id: name for key_id, name in session.execute(select(ApiKey.id, ApiKey.name).where(
        ApiKey.org_id == org_id, ApiKey.id.in_(ids)))} if ids else {}
    return [{**item, "channel_name": names.get(item["channel_id"]), "key_name": keys.get(item.get("key_id"))} for item in items]


def with_delivery(session, org_id: str, items: list[dict]) -> list[dict]:
    """Adds why an exchange's reply may not have reached the person, on a channel that sends it. None when it did."""
    ids = [item["id"] for item in items]
    problems = {exchange_id: reason for exchange_id, reason in session.execute(
        select(ChannelDelivery.exchange_id, ChannelDelivery.reason).where(
            ChannelDelivery.org_id == org_id, ChannelDelivery.exchange_id.in_(ids), ChannelDelivery.status == "failed"))}
    return [{**item, "delivery_failed": item["id"] in problems, "delivery_reason": problems.get(item["id"])} for item in items]


def cutoff(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


class VisitorRepository(OrgRepository):
    def require_parent(self, org_id: str, channel_id: str, identifier: str, retention_days: int) -> None:
        with self.read() as session:
            parent = self.find(session, VisitorExchange, org_id, identifier)
            if not parent or parent.channel_id != channel_id or parent.status == "pending" or parent.created_at < cutoff(retention_days):
                raise ServiceError(400, "The previous response is unavailable.")

    def latest_in_thread(self, org_id: str, channel_id: str, thread: str, retention_days: int) -> str | None:
        """The newest finished exchange of one phone call. The same call name on another channel is another call."""
        with self.read() as session:
            return session.scalar(select(VisitorExchange.id).where(
                VisitorExchange.org_id == org_id, VisitorExchange.channel_id == channel_id,
                VisitorExchange.thread_key == thread, VisitorExchange.status != "pending",
                VisitorExchange.created_at >= cutoff(retention_days),
            ).order_by(VisitorExchange.created_at.desc(), VisitorExchange.id).limit(1))

    def start(self, org_id: str, version: int, question: str, *, previous_exchange_id: str | None,
              retention_days: int, channel_kind: str, channel_id: str,
              response_id: str | None = None, sender: str | None = None,
              delivery_id: str | None = None, key_id: str | None = None,
              thread: str | None = None) -> tuple[str, str, list[dict]]:
        """The new exchange, its conversation, and the earlier messages it follows."""
        exchange_id = response_id or delivery_id or uuid4().hex
        with self.write() as session:
            if delivery_id:
                # What an attempt cut off by a crash left behind. Its reply was never sent.
                session.execute(delete(VisitorExchange).where(
                    VisitorExchange.org_id == org_id, VisitorExchange.id == delivery_id))
            previous = self.find(session, VisitorExchange, org_id, previous_exchange_id) if previous_exchange_id else None
            oldest = cutoff(retention_days)
            history = []
            parent_id, conversation_id = None, exchange_id
            # Follow the specified branch only. A known older ID cannot reveal later replies.
            for _ in range(4):
                if (previous is None or previous.channel_id != channel_id
                        or previous.status == "pending" or previous.created_at < oldest):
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
                                   previous_exchange_id=parent_id, version=version, question=question, answer="",
                                   status="pending", sources=[], steps=[], feedback=None, evaluation_question_id=None,
                                   channel_kind=channel_kind, channel_id=channel_id, sender=sender, key_id=key_id,
                                   thread_key=thread,
                                   created_at=utc_now())
            session.add(item)
            return exchange_id, conversation_id, history

    def finish(self, org_id: str, exchange_id: str, answer: str, status: str, sources: list, steps: list) -> None:
        with self.write() as session:
            item = self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.")
            item.answer, item.status, item.sources, item.steps = answer, status, sources, steps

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

    def search(self, org_id: str, *, status: str | None, feedback: str | None, version: int | None,
             limit: int, offset: int) -> tuple[list[dict], int]:
        conditions = [VisitorExchange.org_id == org_id]
        if status:
            conditions.append(VisitorExchange.status == status)
        if feedback:
            conditions.append(VisitorExchange.feedback == feedback)
        if version is not None:
            conditions.append(VisitorExchange.version == version)
        with self.read() as session:
            total = session.scalar(select(func.count()).select_from(VisitorExchange).where(*conditions))
            items = session.scalars(select(VisitorExchange).where(*conditions)
                                    .order_by(VisitorExchange.created_at.desc(), VisitorExchange.id)
                                    .limit(limit).offset(offset))
            return with_delivery(session, org_id, named(session, org_id, [row(item) for item in items])), total

    def get(self, org_id: str, exchange_id: str) -> dict:
        with self.read() as session:
            found = row(self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found."))
            return with_delivery(session, org_id, named(session, org_id, [found]))[0]

    def conversations(self, org_id: str, *, channel_id: str | None = None, unhelpful: bool = False,
                      limit: int, offset: int) -> tuple[list[dict], int]:
        exchange = VisitorExchange
        partition = exchange.conversation_id
        chronological = (exchange.created_at, exchange.id)
        ranked = select(
            partition.label("id"),
            func.first_value(exchange.question).over(partition_by=partition, order_by=chronological).label("title"),
            func.first_value(exchange.channel_kind).over(partition_by=partition, order_by=chronological).label("channel_kind"),
            func.first_value(exchange.channel_id).over(partition_by=partition, order_by=chronological).label("channel_id"),
            func.max(exchange.created_at).over(partition_by=partition).label("last_activity_at"),
            func.count().over(partition_by=partition).label("exchange_count"),
            func.count().filter(exchange.feedback == "up").over(partition_by=partition).label("helpful_count"),
            func.count().filter(exchange.feedback == "down").over(partition_by=partition).label("unhelpful_count"),
            func.count().filter(exchange.status == "pending").over(partition_by=partition).label("pending_count"),
            func.row_number().over(partition_by=partition, order_by=chronological).label("position"),
        ).where(exchange.org_id == org_id).subquery()
        # A conversation belongs to the channel of its first exchange; "not helpful" means at least one down rating.
        conditions = [ranked.c.position == 1]
        if channel_id:
            conditions.append(ranked.c.channel_id == channel_id)
        if unhelpful:
            conditions.append(ranked.c.unhelpful_count > 0)
        with self.read() as session:
            total = session.scalar(select(func.count()).select_from(ranked).where(*conditions))
            summaries = session.execute(select(
                ranked.c.id, ranked.c.title, ranked.c.channel_kind, ranked.c.channel_id, ranked.c.last_activity_at,
                ranked.c.exchange_count, ranked.c.helpful_count, ranked.c.unhelpful_count, ranked.c.pending_count,
            ).where(*conditions).order_by(ranked.c.last_activity_at.desc(), ranked.c.id)
              .limit(limit).offset(offset)).mappings()
            return named(session, org_id, [dict(summary) for summary in summaries]), total

    def conversation(self, org_id: str, conversation_id: str) -> list[dict]:
        with self.read() as session:
            items = session.scalars(select(VisitorExchange).where(
                VisitorExchange.org_id == org_id, VisitorExchange.conversation_id == conversation_id,
            ).order_by(VisitorExchange.created_at, VisitorExchange.id))
            return with_delivery(session, org_id, named(session, org_id, [row(item) for item in items]))

    def set_feedback(self, org_id: str, exchange_id: str, value: str) -> None:
        with self.write() as session:
            item = self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.")
            if item.status == "pending":
                raise ServiceError(409, "Wait for the answer before rating it.")
            item.feedback = value

    def versions(self, org_id: str) -> list[int]:
        """The versions that answered at least one visitor, newest first: the choices of the version filter."""
        with self.read() as session:
            return list(session.scalars(select(VisitorExchange.version).where(VisitorExchange.org_id == org_id)
                                        .distinct().order_by(VisitorExchange.version.desc())))
