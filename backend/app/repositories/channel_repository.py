from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from app.core.errors import TURN_SECONDS, ServiceError
from app.core.ids import new_id
from app.models.channel import ApiKey, Channel, ChannelDelivery
from app.repositories.base import OrgRepository, row, utc_now

HIDDEN = ("secret",)


def view(item: Channel) -> dict:
    """The row without its secret, and whether it has one."""
    return {**row(item, exclude=HIDDEN), "has_secret": item.secret is not None}


class ChannelRepository(OrgRepository):
    def list(self, org_id: str) -> list[dict]:
        with self.read() as session:
            return [view(item) for item in session.scalars(
                select(Channel).where(Channel.org_id == org_id).order_by(Channel.kind))]

    def get(self, org_id: str, kind: str) -> dict:
        with self.read() as session:
            return view(self.require_kind(session, org_id, kind))

    def locate(self, channel_id: str) -> tuple[str, str] | None:
        """The organization and kind of a channel id. A provider's webhook carries only the id, so this is the one
        lookup besides API keys that does not start from an organization."""
        with self.read() as session:
            found = session.execute(select(Channel.org_id, Channel.kind).where(Channel.id == channel_id)).first()
            return (found.org_id, found.kind) if found else None

    def create(self, org_id: str, kind: str, config: dict, secret: str) -> dict:
        with self.write(org_id) as session:
            if session.scalar(select(Channel.id).where(Channel.org_id == org_id, Channel.kind == kind)):
                raise ServiceError(409, "This channel is already connected.")
            item = self.new(org_id, kind, config)
            item.secret = secret
            session.add(item)
            session.flush()
            return view(item)

    def delete(self, org_id: str, kind: str) -> None:
        with self.write(org_id) as session:
            session.delete(self.require_kind(session, org_id, kind))

    def update(self, org_id: str, kind: str, changes: dict) -> dict:
        with self.write(org_id) as session:
            item = self.require_kind(session, org_id, kind)
            for key, value in changes.items():
                setattr(item, key, value)
            item.updated_at = utc_now()
            return view(item)

    def secret(self, org_id: str, kind: str) -> str | None:
        """The encrypted credentials, for the one service that sends with them."""
        with self.read() as session:
            return self.require_kind(session, org_id, kind).secret

    def set_pin(self, org_id: str, kind: str, release: int | None) -> dict:
        return self.update(org_id, kind, {"release_pin": release})

    @staticmethod
    def require_kind(session, org_id: str, kind: str) -> Channel:
        item = session.scalar(select(Channel).where(Channel.org_id == org_id, Channel.kind == kind))
        if item is None:
            raise ServiceError(404, "Channel not found.")
        return item

    @staticmethod
    def new(org_id: str, kind: str, config: dict) -> Channel:
        return Channel(id=new_id(), org_id=org_id, kind=kind, enabled=False, release_pin=None, config=config, state={},
                       updated_at=utc_now())


class ApiKeyRepository(OrgRepository):
    DIGEST_FIELDS = ("digest",)

    def list(self, org_id: str) -> list[dict]:
        with self.read() as session:
            return [row(item, exclude=self.DIGEST_FIELDS) for item in session.scalars(
                select(ApiKey).where(ApiKey.org_id == org_id).order_by(ApiKey.created_at.desc(), ApiKey.id))]

    def create(self, org_id: str, name: str, prefix: str, digest: str) -> dict:
        with self.write() as session:
            item = ApiKey(id=new_id(), org_id=org_id, name=name, prefix=prefix, digest=digest, created_at=utc_now())
            session.add(item)
            session.flush()
            return row(item, exclude=self.DIGEST_FIELDS)

    def delete(self, org_id: str, key_id: str) -> None:
        with self.write() as session:
            item = self.require(session, ApiKey, org_id, key_id, "API key not found.")
            session.delete(item)

    def organization_of(self, digest: str) -> str | None:
        """The organization a key belongs to. This is how a request that carries only a key gets its organization,
        so it is the one lookup that does not start from one."""
        with self.read() as session:
            return session.scalar(select(ApiKey.org_id).where(ApiKey.digest == digest))


INTERRUPTED = "The answer was interrupted. It was not retried."
UNKNOWN_OUTCOME = "The reply may not have been delivered. It was not sent again."
QUEUE_DOWN = "The reply queue was unavailable."
ACTIVE = ("answering", "sending")


class DeliveryRepository(OrgRepository):
    """Messages received on push channels. Every status change is one conditional update, so two workers can never
    both own a delivery and a reply is never sent twice."""

    def insert(self, org_id: str, kind: str, *, external_id: str, thread_key: str, sender: str, question: str) -> str | None:
        """Stores the message and returns its id, or None when this event id was already received (the unique key)."""
        now = utc_now()
        statement = insert(ChannelDelivery).values(
            id=new_id(), org_id=org_id, channel_kind=kind, external_id=external_id, thread_key=thread_key, sender=sender,
            question=question, status="queued", created_at=now, updated_at=now,
        ).on_conflict_do_nothing(constraint="uq_channel_delivery_external").returning(ChannelDelivery.id)
        with self.write() as session:
            return session.scalar(statement)

    def get(self, org_id: str, delivery_id: str) -> dict:
        with self.read() as session:
            return row(self.require(session, ChannelDelivery, org_id, delivery_id, "Delivery not found."))

    def transition(self, org_id: str, delivery_id: str, *, expected: str, status: str, **values) -> dict | None:
        """Moves a delivery from `expected` to `status` and returns it, or None when someone else already moved it."""
        statement = (update(ChannelDelivery)
                     .where(ChannelDelivery.org_id == org_id, ChannelDelivery.id == delivery_id,
                            ChannelDelivery.status == expected)
                     .values(status=status, updated_at=utc_now(), **values).returning(ChannelDelivery))
        with self.write() as session:
            item = session.scalar(statement)
            return row(item) if item is not None else None

    def claim(self, org_id: str, delivery_id: str) -> dict | None:
        return self.transition(org_id, delivery_id, expected="queued", status="answering")

    def sending(self, org_id: str, delivery_id: str, exchange_id: str) -> bool:
        """The exchange now holds the question, so the delivery no longer keeps it."""
        return self.transition(org_id, delivery_id, expected="answering", status="sending",
                               exchange_id=exchange_id, question=None) is not None

    def sent(self, org_id: str, delivery_id: str) -> bool:
        return self.transition(org_id, delivery_id, expected="sending", status="sent") is not None

    def fail(self, org_id: str, delivery_id: str, reason: str) -> None:
        for expected in ACTIVE:
            if self.transition(org_id, delivery_id, expected=expected, status="failed", reason=reason, question=None):
                return

    def fail_queued(self, org_id: str, delivery_id: str, _message: str) -> None:
        self.transition(org_id, delivery_id, expected="queued", status="failed", reason=QUEUE_DOWN, question=None)

    def queued_ids(self, org_id: str) -> list[str]:
        with self.read() as session:
            return list(session.scalars(select(ChannelDelivery.id).where(
                ChannelDelivery.org_id == org_id, ChannelDelivery.status == "queued",
            ).order_by(ChannelDelivery.created_at, ChannelDelivery.id)))

    def recover(self, org_id: str) -> None:
        """Only the worker recovers. A reply with an unknown outcome and an answer that outlived the turn budget fail
        and are never retried: sending again could answer the sender twice."""
        oldest = (datetime.now(timezone.utc) - timedelta(seconds=TURN_SECONDS)).isoformat()
        with self.write() as session:
            for expected, reason, extra in (("sending", UNKNOWN_OUTCOME, ()),
                                            ("answering", INTERRUPTED, (ChannelDelivery.updated_at < oldest,))):
                session.execute(update(ChannelDelivery).where(
                    ChannelDelivery.org_id == org_id, ChannelDelivery.status == expected, *extra,
                ).values(status="failed", reason=reason, question=None, updated_at=utc_now()))

    def previous_exchange(self, org_id: str, kind: str, thread_key: str, delivery_id: str) -> str | None:
        """The latest exchange answered in this thread, which a new message in it continues from."""
        with self.read() as session:
            return session.scalar(select(ChannelDelivery.exchange_id).where(
                ChannelDelivery.org_id == org_id, ChannelDelivery.channel_kind == kind,
                ChannelDelivery.thread_key == thread_key, ChannelDelivery.id != delivery_id,
                ChannelDelivery.exchange_id.is_not(None),
            ).order_by(ChannelDelivery.created_at.desc(), ChannelDelivery.id.desc()).limit(1))
