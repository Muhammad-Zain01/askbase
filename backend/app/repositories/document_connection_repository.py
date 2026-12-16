from sqlalchemy import select

from app.core.errors import ServiceError
from app.models.tools import DocumentConnection
from app.repositories.base import OrgRepository, row, utc_now


class DocumentConnectionRepository(OrgRepository):
    def list(self, org_id: str) -> dict[str, dict]:
        """Every connection by provider, without its key."""
        with self.read() as db:
            items = db.scalars(select(DocumentConnection).where(DocumentConnection.org_id == org_id))
            return {item.provider: row(item, exclude={"org_id", "encrypted_key"}) for item in items}

    def key(self, org_id: str, provider: str) -> str | None:
        with self.read() as db:
            item = db.get(DocumentConnection, (org_id, provider))
            return item.encrypted_key if item else None

    def active_key(self, org_id: str, provider: str, tested_at: str) -> str:
        """The key, if the connection is still on and unchanged since the turn started."""
        with self.read() as db:
            item = db.get(DocumentConnection, (org_id, provider))
            if not item or not item.enabled or item.tested_at != tested_at:
                raise ServiceError(409, "This integration changed. Try again.")
            return item.encrypted_key

    def save(self, org_id: str, provider: str, encrypted_key: str, account: str) -> None:
        with self.write(org_id) as db:
            db.merge(DocumentConnection(org_id=org_id, provider=provider, encrypted_key=encrypted_key,
                                        account=account, enabled=True, tested_at=utc_now()))

    def disable(self, org_id: str, provider: str) -> None:
        with self.write(org_id) as db:
            item = db.get(DocumentConnection, (org_id, provider))
            if item:
                item.enabled = False

    def delete(self, org_id: str, provider: str) -> None:
        with self.write(org_id) as db:
            item = db.get(DocumentConnection, (org_id, provider))
            if item:
                db.delete(item)
