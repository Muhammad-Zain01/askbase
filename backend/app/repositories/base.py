from contextlib import contextmanager
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ServiceError
from app.models.organization import Organization


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def row(item, exclude=()) -> dict:
    return {column.key: getattr(item, column.key) for column in item.__table__.columns if column.key not in exclude}


class OrgRepository:
    """Shared transaction handling for repositories of tenant-owned rows.

    Every method of a subclass takes the organization first and filters by it, so a row of another organization
    can never be read or changed by id alone.
    """

    def __init__(self, engine):
        self.engine = engine

    def read(self) -> Session:
        return Session(self.engine)

    @contextmanager
    def write(self, org_id: str | None = None):
        """Lock one tenant for multi-row checks, including rows that do not exist yet."""
        with Session(self.engine) as session, session.begin():
            if org_id is not None:
                # FOR NO KEY UPDATE serializes these mutations but permits foreign-key checks.
                session.execute(
                    select(Organization.id).where(Organization.id == org_id).with_for_update(key_share=True)
                )
            yield session

    @staticmethod
    def find(session, model, org_id, identifier):
        return session.scalar(select(model).where(model.id == identifier, model.org_id == org_id))

    @classmethod
    def require(cls, session, model, org_id, identifier, message):
        item = cls.find(session, model, org_id, identifier)
        if item is None:
            raise ServiceError(404, message)
        return item
