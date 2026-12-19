from sqlalchemy import JSON, Integer, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, OrgOwned


class Version(OrgOwned, Base):
    """What visitors and evaluations read: a frozen set of settings and tools over one knowledge snapshot. The snapshot is the
    Qdrant collection made when a Publish copied the draft, named by that version's number. Saving a version as a
    new version shares its snapshot, so several rows can point at one collection. Only `name` and `note` ever
    change after a row is made."""

    __tablename__ = "versions"
    __table_args__ = (
        UniqueConstraint("org_id", "number", name="uq_versions_org_number"),
        UniqueConstraint("org_id", "name", name="uq_versions_org_name"),
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    number: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[int] = mapped_column(Integer)
    settings: Mapped[dict] = mapped_column(JSON)
    # What published answers may use besides the knowledge: frozen with the version, like its settings.
    tools: Mapped[dict] = mapped_column(JSON)
    point_count: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[str] = mapped_column(Text)
