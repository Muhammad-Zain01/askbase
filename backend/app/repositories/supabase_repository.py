"""Serialize only short local transitions. A sending action is never returned to pending."""
from hmac import compare_digest
from time import time
from uuid import uuid4

from sqlalchemy import delete, select, update

from app.core.errors import ServiceError
from app.core.security import digest_of
from app.models.conversation import Message
from app.models.tools import SupabaseAction as Action
from app.models.visitor import VisitorExchange
from app.repositories.base import OrgRepository


class ActionRepository(OrgRepository):
    @staticmethod
    def branch(db, org, message, channel):
        if channel:
            row = db.scalar(select(VisitorExchange.conversation_id).where(
                VisitorExchange.org_id == org, VisitorExchange.id == message, VisitorExchange.channel_id == channel,
                VisitorExchange.status != "pending"))
        else:
            row = db.scalar(select(Message.session_id).where(
                Message.org_id == org, Message.id == message, Message.role == "assistant"))
        if not row:
            raise ServiceError(404, "This review is unavailable.")
        return row

    def activate(self, org, context, message, proof, encrypted):
        now = int(time())
        identifier = uuid4().hex
        with self.write(org) as db:
            branch = self.branch(db, org, message, context["channel"])
            active = db.scalar(select(Action.id).where(Action.org_id == org, Action.branch == branch,
                               Action.status.in_(["pending", "sending"]), Action.expires > now))
            if active:
                raise ServiceError(409, "Finish the existing review before requesting another change.")
            db.add(Action(org_id=org, id=identifier, proof=proof, encrypted=encrypted, context=context,
                          message=message, branch=branch, status="pending", expires=now + 300))
        return identifier

    def load(self, org, identifier, proof, user, channel):
        with self.read() as db:
            item = db.get(Action, (org, identifier))
            if (not item or not proof or not compare_digest(item.proof, proof)
                    or item.context["user"] != user or item.context["channel"] != channel
                    or self.branch(db, org, item.message, channel) != item.branch):
                raise ServiceError(404, "This review is unavailable.")
            return item

    def pending(self, org, identifier, *, expected=None, issue=None, confirm=None, cancel=False, replacement=None):
        with self.write(org) as db:
            item = db.get(Action, (org, identifier), with_for_update=True)
            if not item or item.status != "pending" or item.expires <= time():
                raise ServiceError(409, "This review expired or was already handled.")
            if not cancel and item.encrypted != expected:
                raise ServiceError(409, "These details changed. Review again.")
            if not cancel and (replacement or not issue):
                if not confirm or not item.approval or not compare_digest(item.approval, digest_of(confirm)):
                    raise ServiceError(403, "Review this change again.")
            if issue:
                if replacement:
                    item.encrypted = replacement
                item.approval = digest_of(issue)
                return
            item.status = "declined" if cancel else "sending"
            item.approval = item.encrypted = None

    def finish(self, org, identifier, status, receipt=None):
        with self.write(org) as db:
            db.execute(update(Action).where(Action.org_id == org, Action.id == identifier,
                       Action.status.in_(["sending", "unknown"])).values(status=status, receipt=receipt))

    def expire(self, org):
        now = int(time())
        with self.write(org) as db:
            expired = (Action.org_id == org, Action.expires <= now)
            db.execute(update(Action).where(*expired, Action.status == "pending").values(
                status="expired", encrypted=None, approval=None))
            db.execute(update(Action).where(*expired, Action.status == "sending").values(status="unknown"))
            db.execute(delete(Action).where(Action.org_id == org, Action.expires < now - 86400))
