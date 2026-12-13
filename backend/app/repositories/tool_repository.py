from sqlalchemy import select

from app.core.errors import ServiceError
from app.models.tools import ToolConnection, ToolSettings
from app.repositories.base import OrgRepository, row, utc_now


class ToolRepository(OrgRepository):
    def policy(self, org_id):
        with self.read() as db:
            item = db.get(ToolSettings, org_id)
            return row(item) if item else dict(workspace_activity=True, visitor_activity=False, scraper=None)

    def connections(self, org_id):
        with self.read() as db:
            return {
                c.provider: row(c, exclude={"encrypted_key", "org_id"})
                for c in db.scalars(select(ToolConnection).where(ToolConnection.org_id == org_id))
            }

    def set_policy(self, org_id, changes):
        with self.write() as db:
            if provider := changes.get("scraper"):
                connection = db.get(ToolConnection, (org_id, provider))
                if not connection or not connection.verified:
                    raise ServiceError(409, "Connect and test this integration in Settings first.")
            item = db.get(ToolSettings, org_id) or ToolSettings(org_id=org_id)
            for key, value in changes.items():
                setattr(item, key, value)
            db.add(item)

    def configure(self, org_id, provider, origins=None, encrypted=None):
        with self.write() as db:
            connection = db.get(ToolConnection, (org_id, provider))
            settings = db.get(ToolSettings, org_id)
            if settings and settings.scraper == provider:
                settings.scraper = None
            if origins is None:
                if connection:
                    db.delete(connection)
                return
            if not connection and not encrypted:
                raise ServiceError(422, "Enter the integration API key.")
            connection = connection or ToolConnection(org_id=org_id, provider=provider)
            if encrypted:
                connection.encrypted_key = encrypted
            connection.origins = origins
            connection.tested_at = None
            connection.verified = False
            db.add(connection)

    def credentials(self, org_id, provider, *, testing=False):
        with self.read() as db:
            item = db.get(ToolConnection, (org_id, provider))
            settings = db.get(ToolSettings, org_id)
            if not item or not testing and (not settings or settings.scraper != provider or not item.verified):
                raise ServiceError(409, "This integration is unavailable.")
            return item.encrypted_key, item.origins

    def record_test(self, org_id, provider, snapshot, success):
        with self.write() as db:
            item = db.get(ToolConnection, (org_id, provider))
            if not item or (item.encrypted_key, item.origins) != snapshot:
                raise ServiceError(409, "The integration changed. Test it again.")
            item.tested_at = utc_now()
            item.verified = success
            settings = db.get(ToolSettings, org_id)
            if not success and settings and settings.scraper == provider:
                settings.scraper = None
