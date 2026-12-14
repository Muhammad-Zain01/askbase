from sqlalchemy import select, update

from app.core.errors import ServiceError
from app.core.ids import new_id
from app.models.evaluation import EvaluationRun
from app.models.organization import Organization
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
        """Reports and visitor history must never refer to a different release after deletion."""
        with self.read() as session:
            return session.get(Organization, org_id).last_release_number + 1

    def in_use(self, org_id: str, number: int) -> bool:
        with self.read() as session:
            return session.scalar(select(EvaluationRun.id).where(
                EvaluationRun.org_id == org_id, EvaluationRun.status.in_(("queued", "running")),
                EvaluationRun.config["target"].as_string() == f"r{number}",
            ).limit(1)) is not None

    def add(self, org_id: str, number: int, settings: dict, point_count: int, name: str | None) -> dict:
        with self.write() as session:
            assigned = session.scalar(update(Organization).where(
                Organization.id == org_id, Organization.last_release_number == number - 1,
            ).values(last_release_number=number).returning(Organization.id))
            if assigned is None:
                raise ServiceError(409, "Release numbering changed. Retry publication.")
            item = Release(id=new_id(), org_id=org_id, number=number, name=name, settings=settings,
                           point_count=point_count, created_at=utc_now())
            session.add(item)
            session.flush()
            return row(item)

    def delete(self, org_id: str, number: int) -> None:
        with self.write() as session:
            item = session.scalar(select(Release).where(Release.org_id == org_id, Release.number == number))
            if item is not None:
                session.delete(item)
