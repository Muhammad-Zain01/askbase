from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert

from app.core.errors import ServiceError
from app.core.roles import at_least
from app.models.auth import AuthSession, Membership, SignInEvent, User
from app.repositories.base import OrgRepository, row, utc_now


def iso_in(**delta) -> str:
    return (datetime.now(timezone.utc) + timedelta(**delta)).isoformat()


class UserRepository(OrgRepository):
    """Accounts, the sessions that keep them signed in, and the sign-in audit trail. None of these belongs to one
    organization, so none of them takes one."""

    PRIVATE = ("password_hash",)

    def count(self) -> int:
        with self.read() as session:
            return session.scalar(select(func.count()).select_from(User))

    def by_email(self, email: str) -> dict | None:
        """The account with its password hash, for checking a sign-in. Nothing else should read the hash."""
        with self.read() as session:
            item = session.scalar(select(User).where(User.email == email))
            return row(item) if item else None

    def get(self, user_id: str) -> dict:
        with self.read() as session:
            item = session.get(User, user_id)
            if item is None:
                raise ServiceError(404, "User not found.")
            return row(item, exclude=self.PRIVATE)

    def password_hash(self, user_id: str) -> str:
        with self.read() as session:
            return session.get(User, user_id).password_hash

    def set_password(self, user_id: str, password_hash: str) -> None:
        with self.write() as session:
            session.get(User, user_id).password_hash = password_hash

    def open_session(self, user_id: str, digest: str, days: int) -> None:
        with self.write() as session:
            session.add(AuthSession(digest=digest, user_id=user_id, created_at=utc_now(), expires_at=iso_in(days=days)))
            session.execute(delete(AuthSession).where(AuthSession.expires_at < utc_now()))

    def user_of_session(self, digest: str) -> dict | None:
        with self.read() as session:
            item = session.scalar(select(User).join(AuthSession, AuthSession.user_id == User.id)
                                  .where(AuthSession.digest == digest, AuthSession.expires_at > utc_now()))
            return row(item, exclude=self.PRIVATE) if item else None

    def close_session(self, digest: str) -> None:
        with self.write() as session:
            session.execute(delete(AuthSession).where(AuthSession.digest == digest))

    def close_other_sessions(self, user_id: str, keep: str) -> None:
        with self.write() as session:
            session.execute(delete(AuthSession).where(AuthSession.user_id == user_id, AuthSession.digest != keep))

    def record_sign_in(self, email: str, user_id: str | None, outcome: str, address: str, keep_days: int) -> None:
        with self.write() as session:
            session.add(SignInEvent(id=uuid4().hex, user_id=user_id, email=email, success=outcome == "signed_in",
                                    outcome=outcome, address=address, created_at=utc_now()))
            session.execute(delete(SignInEvent).where(SignInEvent.created_at < iso_in(days=-keep_days)))

    def sign_ins(self, user_id: str, limit: int) -> list[dict]:
        with self.read() as session:
            return [row(item) for item in session.scalars(
                select(SignInEvent).where(SignInEvent.user_id == user_id)
                .order_by(SignInEvent.created_at.desc(), SignInEvent.id).limit(limit))]


class MemberRepository(OrgRepository):
    """Who belongs to each organization and how they may be managed."""

    def roles_of(self, user_id: str) -> dict[str, str]:
        """The organizations a user belongs to, with their role in each."""
        with self.read() as session:
            return dict(session.execute(select(Membership.org_id, Membership.role).where(Membership.user_id == user_id)).all())

    def role_of(self, org_id: str, user_id: str) -> str | None:
        with self.read() as session:
            return session.scalar(select(Membership.role).where(Membership.org_id == org_id, Membership.user_id == user_id))

    @staticmethod
    def member(user: User, membership: Membership) -> dict:
        return {"user_id": user.id, "email": user.email, "name": user.name, "role": membership.role,
                "joined_at": membership.created_at, "is_founder": membership.is_founder}

    def members(self, org_id: str) -> list[dict]:
        with self.read() as session:
            query = (select(User, Membership).join(Membership, Membership.user_id == User.id)
                     .where(Membership.org_id == org_id).order_by(Membership.created_at, User.email))
            return [self.member(user, membership) for user, membership in session.execute(query)]

    def add_account(self, org_id: str, actor_id: str, email: str, password_hash: str | None) -> dict:
        with self.write(org_id) as session:
            actor = session.get(Membership, (org_id, actor_id))
            if actor is None:
                raise ServiceError(404, "Organization not found.")
            if not at_least(actor.role, "admin"):
                raise ServiceError(403, "Only an admin can add team members.")
            account = session.scalar(select(User).where(User.email == email))
            if account:
                if session.get(Membership, (org_id, account.id)):
                    raise ServiceError(409, "This person is already on the team.")
                if password_hash:
                    raise ServiceError(409, "This account already exists. Leave the password blank to add it.")
            else:
                if not password_hash:
                    raise ServiceError(422, "Enter a password for the new account.")
                # Admins in different organizations can invite the same email concurrently.
                account = session.scalar(insert(User).values(
                    id=uuid4().hex, email=email, name=email.split("@", 1)[0][:80],
                    password_hash=password_hash, created_at=utc_now(),
                ).on_conflict_do_nothing(index_elements=[User.email]).returning(User))
                if account is None:
                    raise ServiceError(409, "This account already exists. Leave the password blank to add it.")
            membership = Membership(org_id=org_id, user_id=account.id, role="member", is_founder=False,
                                    created_at=utc_now())
            session.add(membership)
            return self.member(account, membership)

    def change_membership(self, org_id: str, actor_id: str, user_id: str, role: str | None) -> None:
        with self.write(org_id) as session:
            actor = session.get(Membership, (org_id, actor_id))
            member = session.get(Membership, (org_id, user_id))
            if actor is None or member is None:
                raise ServiceError(404, "Member not found.")
            if role is not None or actor_id != user_id:
                if not at_least(actor.role, "admin"):
                    raise ServiceError(403, "Only an admin can manage team members.")
                if "owner" in (member.role, role) and actor.role != "owner":
                    raise ServiceError(403, "Only an owner can manage owners.")
            if member.is_founder and role != "owner":
                raise ServiceError(409, "The founding owner cannot leave or change roles.")
            if member.role == "owner" and role != "owner":
                owners = session.scalar(select(func.count()).select_from(Membership).where(
                    Membership.org_id == org_id, Membership.role == "owner"))
                if owners == 1:
                    raise ServiceError(409, "An organization needs at least one owner.")
            if role is None:
                session.delete(member)
            else:
                member.role = role
