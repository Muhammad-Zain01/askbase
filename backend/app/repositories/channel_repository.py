from collections.abc import Sequence
from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import aliased

from app.core.errors import ServiceError
from app.core.ids import new_id
from app.models.auth import Membership, User
from app.models.channel import ApiKey, Channel, ChannelDelivery
from app.models.version import Version
from app.models.visitor import VisitorExchange
from app.repositories.base import OrgRepository, row, utc_now
from app.schemas.channels import IDENTITY

HIDDEN = ("secret",)
ACCOUNTS = {"gmail": "Gmail address", "telegram": "Telegram bot"}
# How far behind a key's last use may be, so a busy key does not write a row for every request.
USE_INTERVAL = timedelta(minutes=5)


def view(item: Channel) -> dict:
    """The row without its secret, and whether it has one."""
    return {**row(item, exclude=HIDDEN), "has_secret": item.secret is not None}


def person(email: str | None, member_id: str | None) -> dict | None:
    """Who did something with a key. The account outlives the membership, so the name is known after they left."""
    return {"email": email, "member": member_id is not None} if email else None


class ChannelRepository(OrgRepository):
    def enabled_with_latest(self, org_id: str) -> list[dict]:
        """The dashboard needs a consistent read of pins and latest, without keys, secrets or config."""
        latest = select(func.max(Version.number)).where(Version.org_id == org_id).scalar_subquery()
        query = select(Channel.id, Channel.name, Channel.kind, Channel.version_pin, latest.label("latest")).where(
            Channel.org_id == org_id, Channel.enabled.is_(True))
        with self.read() as session:
            return [dict(item) for item in session.execute(query).mappings()]

    def with_activity(self, org_id: str, channel_id: str | None = None) -> list[dict]:
        """One query for the management view. Use the newest retained completed exchange."""
        latest = select(VisitorExchange.created_at).where(
            VisitorExchange.org_id == org_id, VisitorExchange.channel_id == Channel.id,
            VisitorExchange.status != "pending",
        ).order_by(VisitorExchange.created_at.desc()).limit(1).scalar_subquery()
        query = select(Channel, latest).where(Channel.org_id == org_id)
        if channel_id is not None:
            query = query.where(Channel.id == channel_id)
        with self.read() as session:
            return [dict(view(item), last_activity_at=timestamp) for item, timestamp in session.execute(query)]

    def list(self, org_id: str) -> list[dict]:
        with self.read() as session:
            return [view(item) for item in session.scalars(
                select(Channel).where(Channel.org_id == org_id).order_by(Channel.name, Channel.id))]

    def get(self, org_id: str, channel_id: str) -> dict:
        with self.read() as session:
            return view(self.require(session, Channel, org_id, channel_id, "Channel not found."))

    def serving(self, org_id: str, channel_id: str) -> bool:
        """True while the channel exists in this organization and is on. One cheap query, for a tool call's recheck."""
        with self.read() as session:
            return bool(session.scalar(select(exists().where(
                Channel.org_id == org_id, Channel.id == channel_id, Channel.enabled.is_(True)))))

    def locate(self, channel_id: str) -> tuple[str, str] | None:
        """The organization and kind of a channel id. A provider's webhook and a public page carry only the id, so
        this is the one lookup besides API keys that does not start from an organization."""
        with self.read() as session:
            found = session.execute(select(Channel.org_id, Channel.kind).where(Channel.id == channel_id)).first()
            return (found.org_id, found.kind) if found else None

    def widget_frame(self, address: str) -> tuple[str, Sequence[str], dict] | None:
        """Resolve a public embed address only. Never resolve an alias for management or API calls."""
        with self.read() as session:
            found = session.execute(select(Channel.id, Channel.config, Channel.enabled).where(
                Channel.kind == "widget", (Channel.id == address) | (Channel.legacy_embed_id == address))).first()
            if not found:
                return None
            appearance = found.config.get("appearance") if found.enabled else None
            return found.id, found.config["allowed_origins"], appearance or {}

    def enabled_polled(self, kind: str) -> Sequence[tuple[str, str]]:
        """The organization and id of each channel of this kind that is connected and on. The worker checks them
        for new messages, so this is the one lookup besides `locate` that does not start from an organization."""
        with self.read() as session:
            return [(found.org_id, found.id) for found in session.execute(select(Channel.org_id, Channel.id).where(
                Channel.kind == kind, Channel.enabled.is_(True), Channel.secret.is_not(None))
                .order_by(Channel.org_id, Channel.id))]

    def require_free(self, org_id: str, kind: str, name: str, config: dict) -> None:
        """Refuses a taken name or account before a provider is asked for anything. `create` checks again under the
        organization's lock."""
        with self.read() as session:
            self.require_free_name(session, org_id, name)
            self.require_free_account(session, org_id, kind, config)

    def create(self, org_id: str, kind: str, name: str, config: dict, secret: str | None,
               state: dict | None = None) -> dict:
        with self.write(org_id) as session:
            self.require_free_name(session, org_id, name)
            self.require_free_account(session, org_id, kind, config)
            item = self.new(org_id, kind, name, config)
            item.secret = secret
            item.state = state or {}
            session.add(item)
            session.flush()
            return view(item)

    def delete(self, org_id: str, channel_id: str) -> None:
        """Deletes the channel. The database removes its keys and deliveries with it and keeps its conversations."""
        with self.write(org_id) as session:
            session.delete(self.require(session, Channel, org_id, channel_id, "Channel not found."))

    def update(self, org_id: str, channel_id: str, changes: dict) -> dict:
        with self.write(org_id) as session:
            item = self.require(session, Channel, org_id, channel_id, "Channel not found.")
            if "name" in changes and changes["name"] != item.name:
                self.require_free_name(session, org_id, changes["name"])
            for key, value in changes.items():
                # Section saves are patches. Merge under the same organization lock as the write.
                if key == "config" and item.kind in ("web", "widget", "telegram", "vapi"):
                    value = {**item.config, **value}
                setattr(item, key, value)
            if "secret" in changes:
                item.state = {**item.state, "last_error": None}
            item.updated_at = utc_now()
            return view(item)

    def merge_state(self, org_id: str, channel_id: str, changes: dict) -> None:
        """Adds to the channel's state in one transaction under the organization's lock, so the cursor and the
        last error written by different callers never overwrite each other."""
        with self.write(org_id) as session:
            item = self.require(session, Channel, org_id, channel_id, "Channel not found.")
            item.state = {**item.state, **changes}

    def secret(self, org_id: str, channel_id: str) -> str | None:
        """The encrypted credentials, for the one service that sends with them."""
        with self.read() as session:
            return self.require(session, Channel, org_id, channel_id, "Channel not found.").secret

    def set_pin(self, org_id: str, channel_id: str, version: int | None) -> dict:
        return self.update(org_id, channel_id, {"version_pin": version})

    @staticmethod
    def new(org_id: str, kind: str, name: str, config: dict) -> Channel:
        return Channel(id=new_id(), org_id=org_id, kind=kind, name=name, instructions="", enabled=False,
                       version_pin=None, config=config, state={}, updated_at=utc_now())

    @staticmethod
    def require_free_account(session, org_id: str, kind: str, config: dict) -> None:
        """One outside account belongs to one channel of the organization, so nothing it receives is answered twice."""
        if kind not in IDENTITY:
            return
        key = IDENTITY[kind][0]
        if any(taken.get(key) == config[key] for taken in session.scalars(
                select(Channel.config).where(Channel.org_id == org_id, Channel.kind == kind))):
            raise ServiceError(409, f"This {ACCOUNTS[kind]} is already connected to another channel.")

    @staticmethod
    def require_free_name(session, org_id: str, name: str) -> None:
        if session.scalar(select(Channel.id).where(Channel.org_id == org_id, Channel.name == name)):
            raise ServiceError(409, "A channel with this name already exists.")


class ApiKeyRepository(OrgRepository):
    DIGEST_FIELDS = ("digest",)

    def list(self, org_id: str, *, active: bool = False) -> Sequence[dict]:
        """The organization's keys with their channel and the people who created and revoked them, in one query. The
        working ones come first, then the newest."""
        creator, revoker = aliased(User), aliased(User)
        creating, revoking = aliased(Membership), aliased(Membership)
        query = (select(ApiKey, Channel.name, Channel.kind, creator.email, creating.user_id, revoker.email, revoking.user_id)
                 .join(Channel, (Channel.id == ApiKey.channel_id) & (Channel.org_id == ApiKey.org_id))
                 .outerjoin(creator, creator.id == ApiKey.created_by)
                 .outerjoin(creating, (creating.user_id == ApiKey.created_by) & (creating.org_id == ApiKey.org_id))
                 .outerjoin(revoker, revoker.id == ApiKey.revoked_by)
                 .outerjoin(revoking, (revoking.user_id == ApiKey.revoked_by) & (revoking.org_id == ApiKey.org_id))
                 .where(ApiKey.org_id == org_id)
                 .order_by(ApiKey.revoked_at.is_not(None), ApiKey.created_at.desc(), ApiKey.id))
        if active:
            query = query.where(ApiKey.revoked_at.is_(None))
        with self.read() as session:
            return [{**row(key, exclude=self.DIGEST_FIELDS), "channel_name": name, "channel_kind": kind,
                     "created_by": person(created, creates), "revoked_by": person(revoked, revokes)}
                    for key, name, kind, created, creates, revoked, revokes in session.execute(query)]

    def create(self, org_id: str, actor_id: str, channel_id: str, name: str, prefix: str, digest: str) -> dict:
        with self.write() as session:
            item = ApiKey(id=new_id(), org_id=org_id, channel_id=channel_id, name=name, prefix=prefix, digest=digest,
                          created_at=utc_now(), created_by=actor_id)
            session.add(item)
            session.flush()
            email = session.scalar(select(User.email).where(User.id == actor_id))
            return {**row(item, exclude=self.DIGEST_FIELDS), "created_by": person(email, actor_id)}

    def revoke(self, org_id: str, actor_id: str, channel_id: str, key_id: str) -> None:
        """Keeps the row as a record and drops its digest: a release that knows nothing of revoked rows cannot
        accept the key either."""
        with self.write() as session:
            revoked = session.scalar(update(ApiKey).where(
                ApiKey.org_id == org_id, ApiKey.channel_id == channel_id, ApiKey.id == key_id, ApiKey.revoked_at.is_(None),
            ).values(revoked_at=utc_now(), revoked_by=actor_id, digest="revoked:" + key_id).returning(ApiKey.id))
            if revoked is None:
                raise ServiceError(404, "API key not found.")

    def find(self, digest: str) -> dict | None:
        """The working key with this digest and the kind of its channel. A request that carries only a key gets its
        organization here, so it is the one lookup that does not start from one."""
        with self.read() as session:
            found = session.execute(
                select(ApiKey.id, ApiKey.org_id, ApiKey.channel_id, ApiKey.last_used_at, Channel.kind.label("channel_kind"))
                .join(Channel, (Channel.id == ApiKey.channel_id) & (Channel.org_id == ApiKey.org_id))
                .where(ApiKey.digest == digest, ApiKey.revoked_at.is_(None))).mappings().first()
            return dict(found) if found else None

    def touch(self, org_id: str, key_id: str, last_used_at: str | None) -> None:
        """Notes that the key was used, unless that was noted a moment ago. The condition is checked again in the
        statement, so requests that arrive together write once."""
        now = datetime.now(timezone.utc)
        stale = (now - USE_INTERVAL).isoformat()
        if last_used_at is not None and last_used_at >= stale:
            return
        with self.write() as session:
            session.execute(update(ApiKey).where(
                ApiKey.org_id == org_id, ApiKey.id == key_id,
                ApiKey.last_used_at.is_(None) | (ApiKey.last_used_at < stale)).values(last_used_at=now.isoformat()))


INTERRUPTED = "The answer was interrupted twice. It was not tried again."
UNKNOWN_OUTCOME = "The reply may not have been delivered. It was not sent again."
QUEUE_DOWN = "The reply queue was unavailable."
ACTIVE = ("answering", "sending")
# How often a message is answered before a crash is taken to be its own fault.
MAX_ATTEMPTS = 2


class DeliveryRepository(OrgRepository):
    """Messages received on push channels. Every status change is one conditional update, so two workers can never
    both own a delivery and a reply is never sent twice."""

    def insert(self, org_id: str, channel_id: str, *, external_id: str, thread_key: str, sender: str, question: str,
               reply: dict | None = None) -> str | None:
        """Stores the message and returns its id, or None when this event id was already received (the unique key) or the
        channel no longer exists."""
        now = utc_now()
        statement = insert(ChannelDelivery).values(
            id=new_id(), org_id=org_id, channel_id=channel_id, external_id=external_id, thread_key=thread_key, sender=sender,
            question=question, reply=reply, status="queued", created_at=now, updated_at=now,
        ).on_conflict_do_nothing(constraint="uq_channel_delivery_external").returning(ChannelDelivery.id)
        try:
            with self.write() as session:
                return session.scalar(statement)
        except IntegrityError:
            return None  # The channel was removed after the message was accepted.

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
        """Takes a queued delivery, but only while its channel still exists and is on: the same statement that claims
        it checks, so a channel switched off or removed meanwhile is never answered."""
        on = exists().where(Channel.id == ChannelDelivery.channel_id, Channel.org_id == org_id, Channel.enabled.is_(True))
        statement = (update(ChannelDelivery)
                     .where(ChannelDelivery.org_id == org_id, ChannelDelivery.id == delivery_id,
                            ChannelDelivery.status == "queued", on)
                     .values(status="answering", attempts=ChannelDelivery.attempts + 1, updated_at=utc_now())
                     .returning(ChannelDelivery))
        with self.write() as session:
            item = session.scalar(statement)
            return row(item) if item is not None else None

    def fail_unavailable(self, org_id: str, delivery_id: str, reason: str) -> None:
        """Fails a queued delivery whose channel was switched off. One whose channel was removed is already gone."""
        off = ~exists().where(Channel.id == ChannelDelivery.channel_id, Channel.enabled.is_(True))
        with self.write() as session:
            session.execute(update(ChannelDelivery).where(
                ChannelDelivery.org_id == org_id, ChannelDelivery.id == delivery_id, ChannelDelivery.status == "queued",
                off).values(status="failed", reason=reason, question=None, updated_at=utc_now()))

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

    def recover(self, org_id: str, started_at: str) -> None:
        """Only the worker recovers, and only what a worker before it left: one worker owns a data directory, so a row
        last touched before this one started belongs to a dead one. A reply with an unknown outcome fails and is never
        sent again. An interrupted answer was never sent, so it is queued once more, and fails after that."""
        left = (ChannelDelivery.org_id == org_id, ChannelDelivery.updated_at < started_at)
        failed = {"status": "failed", "question": None, "updated_at": utc_now()}
        with self.write() as session:
            session.execute(update(ChannelDelivery).where(*left, ChannelDelivery.status == "sending")
                            .values(reason=UNKNOWN_OUTCOME, **failed))
            session.execute(update(ChannelDelivery).where(
                *left, ChannelDelivery.status == "answering", ChannelDelivery.attempts >= MAX_ATTEMPTS,
            ).values(reason=INTERRUPTED, **failed))
            session.execute(update(ChannelDelivery).where(*left, ChannelDelivery.status == "answering")
                            .values(status="queued", updated_at=utc_now()))

    def previous_exchange(self, org_id: str, channel_id: str, thread_key: str, delivery_id: str) -> str | None:
        """The latest exchange answered in this thread, which a new message in it continues from."""
        with self.read() as session:
            return session.scalar(select(ChannelDelivery.exchange_id).where(
                ChannelDelivery.org_id == org_id, ChannelDelivery.channel_id == channel_id,
                ChannelDelivery.thread_key == thread_key, ChannelDelivery.id != delivery_id,
                ChannelDelivery.exchange_id.is_not(None),
            ).order_by(ChannelDelivery.created_at.desc(), ChannelDelivery.id.desc()).limit(1))
