from sqlalchemy import JSON, Integer, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class Release(OrgOwned, Base):
    """One publish of an organization's draft. The knowledge itself is the immutable Qdrant collection for this
    number; the row keeps what the collection cannot: when it was made and the settings it answers with."""

    __tablename__ = "releases"
    __table_args__ = (UniqueConstraint("org_id", "number", name="uq_releases_org_number"),)
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str | None] = mapped_column(Text)
    number: Mapped[int] = mapped_column(Integer)
    settings: Mapped[dict] = mapped_column(JSON)
    point_count: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[str] = mapped_column(Text)
