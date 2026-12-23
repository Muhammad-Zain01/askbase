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

    def save_app(self, org_id, kind, name, url, definitions, encrypted_headers, *, replace, enabled=()):
        """An organization connects an app once. A new key keeps every switch. A new address, or a definition this
        release changed, turns the tools it concerns off until they are switched on again. `enabled` names the tools that
        are on from the first connection."""
        with self.write(org_id) as db:
            items = db.scalars(select(DraftConnector).where(DraftConnector.org_id == org_id)).all()
            item = next((item for item in items if item.kind == kind), None)
            if replace and item is None:
                raise ServiceError(404, "Connection not found.")
            if item is None:
                if len(items) >= 8:
                    raise ServiceError(409, "Remove a connection before adding another. The limit is eight.")
                if name.casefold() in {other.name.casefold() for other in items}:
                    raise ServiceError(409, f"A Custom API is already called {name}. Rename it first.")
                item = DraftConnector(org_id=org_id, id=uuid4().hex, kind=kind, name=name, url=url,
                                      definitions=definitions, enabled=list(enabled), revision=uuid4().hex)
                db.add(item)
            elif not replace:
                raise ServiceError(409, f"{name} is already connected.")
            elif definitions != item.definitions:
                same = {key for key, value in definitions.items() if item.definitions.get(key) == value}
                item.enabled = [key for key in item.enabled if key in same]
                item.changed = [key for key in item.changed if key in same]
                item.visitor_tools = [key for key in item.visitor_tools if key in same]
                item.instructions = {key: text for key, text in item.instructions.items() if key in definitions}
                item.definitions, item.url, item.revision = definitions, url, uuid4().hex
            item.encrypted_headers = encrypted_headers
            db.flush()
            db.refresh(item)
            db.expunge(item)
            return item

    def add_tools(self, org_id, identifier, definitions):
        """Lists the tools a newer release brought, switched off. Saved ones stay exactly as they were reviewed."""
        with self.write(org_id) as db:
            item = self._get(db, org_id, identifier, None)
            if added := {name: value for name, value in definitions.items() if name not in item.definitions}:
                # In the release's order, so each kind of record stays together.
                everything = item.definitions | added
                item.definitions = {name: everything[name] for name in [*definitions, *(everything.keys() - definitions.keys())]}

    def allow_visitors(self, org_id, identifier, change):
        with self.write(org_id) as db:
            item = self._get(db, org_id, identifier, change.revision)
            if item.definitions.get(change.name, {}).get("audience") != "optional":
                raise ServiceError(404, "Tool not found.")
            item.visitor_tools = sorted({*item.visitor_tools, change.name} if change.allowed
                                        else {*item.visitor_tools} - {change.name})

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
