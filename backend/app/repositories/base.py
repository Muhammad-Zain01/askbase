from contextlib import contextmanager
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ServiceError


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
    def write(self):
        # BEGIN IMMEDIATE reserves SQLite's writer first, which serializes competing writers.
        with self.engine.connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as session, session.begin():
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
