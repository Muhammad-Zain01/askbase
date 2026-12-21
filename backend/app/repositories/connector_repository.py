from uuid import uuid4

from time import time

from sqlalchemy import delete, select

from app.core.errors import ServiceError
from app.models.tools import DraftConnector, with_instruction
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

    def check(self, org_id, identifier, name, *, revision=None, definition=None) -> DraftConnector:
        """Before a remote call. Draft chat gives the `revision` reviewed on the Tools page, and the operation must still
        be on. A version gives the `definition` it froze, and the connector must still hold exactly that."""
        with self.read() as db:
            item = self._get(db, org_id, identifier, revision)
            if definition is None:
                if name not in item.enabled:
                    raise ServiceError(409, "This tool is off.")
            elif item.definitions.get(name) != definition:
                raise ServiceError(409, "This tool changed and is unavailable until it is reviewed.")
            return item

    def instruct(self, org_id, previous, change):
        with self.write(org_id) as db:
            item = self._get(db, org_id, previous.id, change.revision)
            if (item.encrypted_token, item.encrypted_headers) != (previous.encrypted_token, previous.encrypted_headers):
                raise ServiceError(409, "Credentials changed. Review the connection and try again.")
            if change.name not in item.definitions:
                raise ServiceError(404, "Tool not found.")
            item.instructions = with_instruction(item.instructions, change.name, change.text)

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

    def replace_credentials(self, org_id, identifier, encrypted_headers):
        """Only the secrets: the id, definition, revision, switches and review state stay, and so do the versions."""
        with self.write(org_id) as db:
            self._get(db, org_id, identifier).encrypted_headers = encrypted_headers

    def update(self, org_id, identifier, revision, *, name, url, definitions, encrypted_headers):
        """A changed definition turns the tool off until it is switched on again. A new name or new secrets do not."""
        with self.write(org_id) as db:
            item = self._get(db, org_id, identifier, revision)
            others = db.scalars(select(DraftConnector.name).where(
                DraftConnector.org_id == org_id, DraftConnector.id != identifier)).all()
            if name.casefold() in {other.casefold() for other in others}:
                raise ServiceError(409, "Choose a different connection name.")
            if definitions != item.definitions:
                (old,), (new,) = item.definitions, definitions
                if old in item.instructions:
                    item.instructions = {new: item.instructions[old]}
                item.definitions, item.enabled, item.changed = definitions, [], []
            item.name, item.url, item.encrypted_headers = name, url, encrypted_headers
            item.revision = uuid4().hex
            db.flush()
            db.expunge(item)
            return item

    def remove(self, org_id, identifier):
        with self.write(org_id) as db:
            db.delete(self._get(db, org_id, identifier))
