from sqlalchemy import func, select, update

from app.core.errors import ServiceError
from app.core.ids import new_id
from app.models.evaluation import EvaluationRun
from app.models.organization import Organization
from app.models.version import Version
from app.repositories.base import OrgRepository, row, utc_now


class VersionRepository(OrgRepository):
    def list(self, org_id: str) -> list[dict]:
        with self.read() as session:
            return [row(item) for item in session.scalars(
                select(Version).where(Version.org_id == org_id).order_by(Version.number.desc()))]

    def get(self, org_id: str, number: int) -> dict:
        with self.read() as session:
            item = session.scalar(select(Version).where(Version.org_id == org_id, Version.number == number))
            if item is None:
                raise ServiceError(404, "Version not found.")
            return row(item)

    def next_number(self, org_id: str) -> int:
        """Reports and visitor history must never refer to a different version after deletion."""
        with self.read() as session:
            return session.get(Organization, org_id).last_version_number + 1

    def latest_number(self, org_id: str) -> int | None:
        with self.read() as session:
            return session.scalar(select(func.max(Version.number)).where(Version.org_id == org_id))

    def evaluating(self, org_id: str) -> set[int]:
        """The versions that queued or running evaluations target."""
        with self.read() as session:
            targets = session.scalars(select(EvaluationRun.config["target"].as_string()).where(
                EvaluationRun.org_id == org_id, EvaluationRun.status.in_(("queued", "running"))))
            return {int(target[1:]) for target in targets if target and target[0] == "v" and target[1:].isdigit()}

    def snapshot_of(self, org_id: str, number: int) -> int | None:
        """The knowledge snapshot a version reads, or None once the version is gone. This is the only place a version
        number becomes a snapshot number."""
        with self.read() as session:
            return session.scalar(select(Version.snapshot).where(Version.org_id == org_id, Version.number == number))

    def snapshots(self, org_id: str) -> set[int]:
        with self.read() as session:
            return set(session.scalars(select(Version.snapshot).where(Version.org_id == org_id).distinct()))

    def add(self, org_id: str, number: int, snapshot: int, settings: dict, tools: dict, point_count: int, name: str,
            note: str | None) -> dict:
        with self.write(org_id) as session:
            assigned = session.scalar(update(Organization).where(
                Organization.id == org_id, Organization.last_version_number == number - 1,
            ).values(last_version_number=number).returning(Organization.id))
            if assigned is None:
                raise ServiceError(409, "Version numbering changed. Retry.")
            self.require_free_name(session, org_id, name)
            item = Version(id=new_id(), org_id=org_id, number=number, snapshot=snapshot, name=name, note=note,
                           settings=settings, tools=tools, point_count=point_count, created_at=utc_now())
            session.add(item)
            session.flush()
            return row(item)

    def describe(self, org_id: str, number: int, changes: dict) -> dict:
        """A version's name and note. Settings, snapshot and counts are frozen."""
        if not changes or set(changes) - {"name", "note"}:
            raise ValueError("Only a version's name and note can change here.")
        with self.write(org_id) as session:
            item = session.scalar(select(Version).where(Version.org_id == org_id, Version.number == number))
            if item is None:
                raise ServiceError(404, "Version not found.")
            if "name" in changes and changes["name"] != item.name:
                self.require_free_name(session, org_id, changes["name"])
            for key, value in changes.items():
                setattr(item, key, value)
            session.flush()
            return row(item)

    def replace_tools(self, org_id: str, number: int, tools: dict) -> dict:
        """The version's tools, already validated by `ToolFreezer`."""
        with self.write(org_id) as session:
            item = session.scalar(select(Version).where(Version.org_id == org_id, Version.number == number))
            if item is None:
                raise ServiceError(404, "Version not found.")
            item.tools = tools
            session.flush()
            return row(item)

    def delete(self, org_id: str, number: int) -> int | None:
        """Removes the row. Returns its snapshot when no remaining version reads it, so the caller can remove the
        collection, and None while another version still does."""
        with self.write(org_id) as session:
            item = session.scalar(select(Version).where(Version.org_id == org_id, Version.number == number))
            if item is None:
                return None
            snapshot = item.snapshot
            session.delete(item)
            session.flush()
            shared = session.scalar(select(func.count()).select_from(Version).where(
                Version.org_id == org_id, Version.snapshot == snapshot))
            return None if shared else snapshot

    def check_name(self, org_id: str, name: str) -> None:
        """Refuses a taken name before any knowledge is copied. `add` checks again under the organization's lock."""
        with self.read() as session:
            self.require_free_name(session, org_id, name)

    @staticmethod
    def require_free_name(session, org_id: str, name: str) -> None:
        if session.scalar(select(Version.id).where(Version.org_id == org_id, Version.name == name)):
            raise ServiceError(409, "A version with this name already exists.")
