from sqlalchemy import func, select

from app.core.errors import ServiceError
from app.core.ids import new_id
from app.models.release import Release
from app.repositories.base import OrgRepository, row, utc_now


class ReleaseRepository(OrgRepository):
    def list(self, org_id: str) -> list[dict]:
        with self.read() as session:
            return [row(item) for item in session.scalars(
                select(Release).where(Release.org_id == org_id).order_by(Release.number.desc()))]

    def get(self, org_id: str, number: int) -> dict:
        with self.read() as session:
            item = session.scalar(select(Release).where(Release.org_id == org_id, Release.number == number))
            if item is None:
                raise ServiceError(404, "Release not found.")
            return row(item)

    def next_number(self, org_id: str) -> int:
        """Numbers only grow: retention removes the oldest releases, never the newest."""
        with self.read() as session:
            return (session.scalar(select(func.max(Release.number)).where(Release.org_id == org_id)) or 0) + 1

    def add(self, org_id: str, number: int, settings: dict, point_count: int) -> dict:
        with self.write() as session:
            item = Release(id=new_id(), org_id=org_id, number=number, settings=settings,
                           point_count=point_count, created_at=utc_now())
            session.add(item)
            session.flush()
            return row(item)

    def delete(self, org_id: str, number: int) -> None:
        with self.write() as session:
            item = session.scalar(select(Release).where(Release.org_id == org_id, Release.number == number))
            if item is not None:
                session.delete(item)
