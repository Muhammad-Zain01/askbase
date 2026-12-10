from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

ROLES = ("owner", "admin", "member")


class User(Base):
    """A person who can sign in. Accounts belong to no organization: memberships connect them."""

    __tablename__ = "users"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    email: Mapped[str] = mapped_column(Text, unique=True)
    name: Mapped[str] = mapped_column(Text)
    password_hash: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)


class Membership(Base):
    """A user's role in an organization. Every organization has at least one owner."""

    __tablename__ = "memberships"
    __table_args__ = (CheckConstraint("role IN ('owner', 'admin', 'member')"),)
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id"), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(Text)
    is_founder: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[str] = mapped_column(Text)


class AuthSession(Base):
    """A browser signed in as a user. Only the digest of the session token is stored."""

    __tablename__ = "auth_sessions"
    digest: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id"), index=True)
    created_at: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[str] = mapped_column(Text)


class SignInEvent(Base):
    """The audit trail of sign-in attempts: who tried, from where, and what came of it. It never holds a password
    or a token."""

    __tablename__ = "sign_in_events"
    __table_args__ = (Index("ix_sign_in_events_user_created", "user_id", "created_at"),)
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    # Null when the email matched no account.
    user_id: Mapped[str | None] = mapped_column(Text, ForeignKey("users.id"))
    email: Mapped[str] = mapped_column(Text)
    success: Mapped[bool] = mapped_column(Boolean)
    # signed_in, bad_password, unknown_email or too_many_attempts.
    outcome: Mapped[str] = mapped_column(Text)
    address: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(Text)
