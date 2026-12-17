from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Numeric, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class UsageCoverage(Base):
    __tablename__ = "usage_coverage"
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    gap_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UsageAttempt(Base):
    __tablename__ = "usage_attempts"
    __table_args__ = (
        Index("ix_usage_org_time", "org_id", "started_at"),
        CheckConstraint("amount IS NULL OR amount >= 0", name="ck_usage_nonnegative"),
        CheckConstraint("status IN ('pending','completed','failed','cancelled','rejected','uncertain')",
                        name="ck_usage_status"),
        CheckConstraint("basis IN ('incomplete','unpriced','free','estimated','reported')", name="ck_usage_basis"),
    )
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[UUID] = mapped_column(primary_key=True)
    parent_id: Mapped[UUID]
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    channel: Mapped[str] = mapped_column(Text)
    operation: Mapped[str] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(Text)
    job_id: Mapped[UUID | None]
    run_id: Mapped[UUID | None]
    release: Mapped[int | None]
    status: Mapped[str] = mapped_column(Text)
    quantities: Mapped[dict] = mapped_column(JSONB)
    basis: Mapped[str] = mapped_column(Text)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(38, 18))
    currency: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str | None] = mapped_column(Text)
    revision: Mapped[str | None] = mapped_column(Text)
    unit: Mapped[str | None] = mapped_column(Text)
    effective_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    effective_to: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
