from sqlalchemy import select

from app.core.errors import ServiceError
from app.models.tools import WEB_FIELDS, ToolConnection, ToolSettings, with_instruction
from app.repositories.base import OrgRepository, row, utc_now
from app.schemas.web import WebLimits


class ToolRepository(OrgRepository):
    def policy(self, org_id):
        with self.read() as db:
            item = db.get(ToolSettings, org_id)
            return row(item, exclude={"org_id"}) if item else dict(
                draft_switches={}, instructions={}, workspace_activity=True, visitor_activity=False, web_call_limit=3, **dict.fromkeys(WEB_FIELDS)
            )

    def instruct(self, org_id, name, text):
        with self.write(org_id) as db:
            item = db.get(ToolSettings, org_id) or ToolSettings(org_id=org_id)
            item.instructions = with_instruction(item.instructions, name, text)
            db.add(item)

    def switch(self, org_id, name, enabled):
        with self.write(org_id) as db:
            item = db.get(ToolSettings, org_id) or ToolSettings(org_id=org_id)
            item.draft_switches = {**(item.draft_switches or {}), name: enabled}
            db.add(item)

    def connections(self, org_id):
        with self.read() as db:
            return {
                c.provider: dict(
                    origins=c.websites, restrict_websites=c.restrict_websites,
                    tested_at=c.tested_at, verified=c.verified,
                    limits=WebLimits.model_validate(c.preferences.get("limits", {})).model_dump(),
                    saved_capabilities=c.preferences.get("capabilities", []),
                )
                for c in db.scalars(select(ToolConnection).where(ToolConnection.org_id == org_id))
            }

    def encrypted_keys(self, org_id) -> list[str]:
        with self.read() as db:
            return list(db.scalars(select(ToolConnection.encrypted_key).where(ToolConnection.org_id == org_id)))

    @staticmethod
    def remember_capabilities(item, connection):
        enabled = [key for key in WEB_FIELDS if getattr(item, key) == connection.provider]
        if enabled:
            connection.preferences = {**connection.preferences, "capabilities": enabled}

    def set_policy(self, org_id, changes):
        """Apply only what is named. Each web capability has one provider, and assigning one leaves the others alone."""
        changes = changes.copy()
        limits, limited = changes.pop("limits", None), changes.pop("provider", None)
        assigned = {field: changes.pop(field) for field in WEB_FIELDS if field in changes}
        with self.write(org_id) as db:
            item = db.get(ToolSettings, org_id) or ToolSettings(org_id=org_id)
            if assigned or limits is not None:
                previous = {getattr(item, field) for field in WEB_FIELDS} - {None}
                active = {assigned.get(field, getattr(item, field)) for field in WEB_FIELDS} - {None}
                # Remember what a provider served before it loses its last capability.
                for provider in previous - active:
                    connection = db.get(ToolConnection, (org_id, provider))
                    if connection:
                        self.remember_capabilities(item, connection)
                for field, provider in assigned.items():
                    setattr(item, field, provider)
                for provider in active | ({limited} if limits is not None else set()):
                    connection = db.get(ToolConnection, (org_id, provider))
                    if not connection or not connection.verified:
                        raise ServiceError(409, "Connect and test this integration first.")
                    if (provider == "contextdev" and item.search_news == provider
                            and connection.restrict_websites and len(connection.websites) > 3):
                        raise ServiceError(422, "Context.dev news supports up to three allowed websites.")
                    self.remember_capabilities(item, connection)
                    if limits is not None and provider == limited:
                        merged = {**connection.preferences.get("limits", {}), **limits}
                        connection.preferences = {**connection.preferences, "limits": WebLimits.model_validate(merged).model_dump()}
            for key, value in changes.items():
                setattr(item, key, value)
            db.add(item)

    def configure(self, org_id, provider, changes, encrypted=None):
        with self.write(org_id) as db:
            connection = db.get(ToolConnection, (org_id, provider))
            settings = db.get(ToolSettings, org_id)
            if settings and connection:
                self.remember_capabilities(settings, connection)
                settings.deactivate(provider)
            if changes is None:
                if connection:
                    db.delete(connection)
                return
            if not connection and not encrypted:
                raise ServiceError(422, "Enter the integration API key.")
            connection = connection or ToolConnection(
                org_id=org_id, provider=provider, origins="", restrict_websites=False,
            )
            if encrypted:
                connection.encrypted_key = encrypted
            # A key rotation or switch-only change must preserve the saved websites.
            if "origins" in changes:
                connection.origins = ",".join(changes["origins"])
            if "restrict_websites" in changes:
                connection.restrict_websites = changes["restrict_websites"]
            elif changes.get("origins"):
                connection.restrict_websites = True
            if connection.restrict_websites and not connection.origins:
                raise ServiceError(422, "Add at least one website or turn off website restrictions.")
            connection.tested_at = None
            connection.verified = False
            db.add(connection)

    def check_assignment(self, org_id, provider, capability, expected):
        """Reject a changed provider assignment or connection before dispatch, without returning any secrets. Whether
        the turn may use web tools at all is the turn's policy, checked by the registry."""
        with self.read() as db:
            policy = db.get(ToolSettings, org_id)
            connection = db.get(ToolConnection, (org_id, provider))
            if (
                not policy or getattr(policy, capability) != provider
                or not connection or not connection.verified or connection.tested_at != expected["tested_at"]
                or connection.restrict_websites != expected["restrict_websites"]
                or connection.websites != expected["origins"]
                or WebLimits.model_validate(connection.preferences.get("limits", {})).model_dump() != expected["limits"]
            ):
                raise ServiceError(409, "This integration changed. Try again.")

    def credentials(self, org_id, provider, *, testing=False, capability="scraper", with_limits=False):
        with self.read() as db:
            item = db.get(ToolConnection, (org_id, provider))
            settings = db.get(ToolSettings, org_id)
            if not item or not testing and (not settings or getattr(settings, capability) != provider or not item.verified):
                raise ServiceError(409, "This integration is unavailable.")
            if with_limits:
                return (*item.credentials, WebLimits.model_validate(item.preferences.get("limits", {})))
            return item.credentials

    def verify(self, org_id, provider, snapshot):
        with self.write(org_id) as db:
            item = db.get(ToolConnection, (org_id, provider))
            if not item or item.credentials != snapshot:
                raise ServiceError(409, "The integration changed. Test it again.")
            item.tested_at = utc_now()
            item.verified = True
