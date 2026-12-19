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

    def toggle(self, org_id, identifier, change):
        with self.write(org_id) as db:
            item = self._get(db, org_id, identifier, change.revision)
            if change.name not in item.definitions:
                raise ServiceError(404, "Tool not found.")
            enabled = set(item.enabled)
            if change.enabled:
                if item.kind == "supabase" and (item.gateway.get("offline") or change.name in item.gateway.get("stale", [])):
                    raise ServiceError(409, "Refresh and review this tool before enabling it.")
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

    def replace_credentials(self, org_id, identifier, encrypted_token, encrypted_headers):
        """Only the secrets: the id, definition, revision, switches and review state stay, and so do the versions."""
        with self.write(org_id) as db:
            item = self._get(db, org_id, identifier)
            item.encrypted_token, item.encrypted_headers = encrypted_token, encrypted_headers

    def remove(self, org_id, identifier):
        with self.write(org_id) as db:
            db.delete(self._get(db, org_id, identifier))

    def rotate_gateway(self, org, previous, encrypted, count):
        with self.write(org) as db:
            item = self._get(db, org, previous.id, previous.revision)
            item.encrypted_token = encrypted
            item.gateway = dict(item.gateway, generation=uuid4().hex, count=count, offline=False)
            item.metadata_page = None
            item.revision = uuid4().hex

    def cached(self, org, identifier):
        with self.read() as db:
            return self._get(db, org, identifier).metadata_page

    def store_page(self, org, previous, page, stale, *, failed=False):
        with self.write(org) as db:
            item = self._get(db, org, previous.id, previous.revision)
            if page is not None and not failed:
                item.metadata_page = page
            gateway = dict(item.gateway, offline=failed)
            if page:
                gateway.update(count=page["total"], checked=page["checked"])
            if stale:
                gateway["stale"] = sorted(set(gateway.get("stale", [])) | stale)
                item.enabled = [n for n in item.enabled if n not in stale]
                item.revision = uuid4().hex
            item.gateway = gateway

    def operation(self, org, previous, name, definition):
        from app.models.channel import Channel

        with self.write(org) as db:
            item = self._get(db, org, previous.id, previous.revision)
            definitions = dict(item.definitions)
            if name and name not in definitions:
                raise ServiceError(404, "Tool not found.")
            if definition:
                spec = definition["spec"]
                if item.gateway.get("offline"):
                    raise ServiceError(409, "Refresh the connection before saving.")
                channels = set(spec["channels"])
                if channels and channels != set(db.scalars(select(Channel.id).where(
                        Channel.org_id == org, Channel.kind.in_(("web", "widget")), Channel.id.in_(channels)))):
                    raise ServiceError(422, "Select Web chats or widgets from this organization.")
                if any(d["spec"]["label"].casefold() == spec["label"].casefold()
                       for key, d in definitions.items() if key != name):
                    raise ServiceError(409, "Choose a unique tool name.")
                name = name or uuid4().hex
                definitions[name] = definition
                if len(definitions) > 20:
                    raise ServiceError(409, "A connection can have up to 20 tools.")
            else:
                del definitions[name]
            item.definitions = definitions
            item.enabled = [n for n in item.enabled if n != name]
            item.changed = sorted((set(item.changed) | {name}) & definitions.keys())
            item.gateway = dict(item.gateway, stale=[n for n in item.gateway.get("stale", []) if n != name])
            item.revision = uuid4().hex
            return {"name": name, "revision": item.revision}

    def restrict(self, org, identifier, revision, suspended, name=None):
        with self.write(org) as db:
            item = self._get(db, org, identifier, revision)
            if item.kind != "supabase" or (name is not None and name not in item.definitions):
                raise ServiceError(404, "Tool not found.")
            if name is None:
                item.gateway = dict(item.gateway, suspended=suspended, epoch=uuid4().hex)
            else:
                held = set(item.gateway.get("held", []))
                if suspended:
                    held.add(name)
                else:
                    held.discard(name)
                item.gateway = dict(item.gateway, held=sorted(held), epoch=uuid4().hex)
            item.revision = uuid4().hex
