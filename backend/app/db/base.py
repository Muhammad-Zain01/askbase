from sqlalchemy import ForeignKey, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column


class Base(DeclarativeBase):
    pass


class OrgOwned:
    """Every tenant-owned table carries the organization that owns the row."""

    @declared_attr
    def org_id(cls) -> Mapped[str]:
        return mapped_column(Text, ForeignKey("organizations.id"), index=True)
