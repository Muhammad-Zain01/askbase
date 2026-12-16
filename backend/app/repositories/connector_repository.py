from uuid import uuid4

from sqlalchemy import select

from app.core.errors import ServiceError
from app.models.tools import DraftConnector
from app.repositories.base import OrgRepository


class ConnectorRepository(OrgRepository):
    def catalog(self, org_id: str) -> list[DraftConnector]:
        with self.read() as db:
            return list(
                db.scalars(
                    select(DraftConnector).where(DraftConnector.org_id == org_id).order_by(DraftConnector.name)
                )
            )

    def add(self, org_id: str, item: DraftConnector):
        with self.write(org_id) as db:
            names = db.scalars(select(DraftConnector.name).where(DraftConnector.org_id == org_id)).all()
            if len(names) >= 8:
                raise ServiceError(409, "Remove a connection before adding another. The limit is eight.")
            if item.name.casefold() in {name.casefold() for name in names}:
                raise ServiceError(409, "Choose a different connection name.")
            item.org_id = org_id
            db.add(item)
            db.flush()
            db.expunge(item)

    @staticmethod
    def _get(db, org_id, identifier, revision=None):
        item = db.get(DraftConnector, (org_id, identifier))
        if item is None:
            raise ServiceError(404, "Connection not found.")
        if revision is not None and revision != item.revision:
            raise ServiceError(409, "The available tools changed. Reload and review them.")
        return item

    def get(self, org_id: str, identifier: str) -> DraftConnector:
        with self.read() as db:
            return self._get(db, org_id, identifier)

    def check(self, org_id, identifier, revision, name):
        with self.read() as db:
            if name not in self._get(db, org_id, identifier, revision).enabled:
                raise ServiceError(409, "This tool is off.")

    def toggle(self, org_id, identifier, change):
        with self.write(org_id) as db:
            item = self._get(db, org_id, identifier, change.revision)
            if change.name not in item.definitions:
                raise ServiceError(404, "Tool not found.")
            enabled = set(item.enabled)
            if change.enabled:
                if change.name in item.changed:
                    if not change.reviewed:
                        raise ServiceError(409, "Review the changed definition in Tools before enabling it.")
                    item.changed = [name for name in item.changed if name != change.name]
                enabled.add(change.name)
            else:
                enabled.discard(change.name)
            item.enabled = sorted(enabled)

    def refresh(self, org_id, previous, definitions):
        with self.write(org_id) as db:
            item = self._get(db, org_id, previous.id, previous.revision)
            if definitions != item.definitions:
                # Invalidate approval even for a currently disabled operation. A subsequent
                # refresh must not clear a pending review when another definition changes.
                changed = {
                    name for name in definitions.keys() & item.definitions.keys()
                    if definitions[name] != item.definitions[name]
                }
                item.changed = sorted((changed | set(item.changed)) & definitions.keys())
                item.enabled = [name for name in item.enabled if name in definitions and name not in item.changed]
                item.definitions = definitions
                item.revision = uuid4().hex

    def remove(self, org_id, identifier):
        with self.write(org_id) as db:
            db.delete(self._get(db, org_id, identifier))
