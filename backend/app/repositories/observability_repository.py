from uuid import uuid4

from sqlalchemy import update

from app.core.errors import ServiceError
from app.models.observability import LangfuseConnection
from app.repositories.base import OrgRepository, utc_now

SECRET_AGAIN = "Enter the secret key for this address and public key."


class ObservabilityRepository(OrgRepository):
    def get(self, org_id: str) -> LangfuseConnection | None:
        with self.read() as session:
            return session.get(LangfuseConnection, org_id)

    def save(self, org_id: str, base_url: str, public_key: str, *, enabled: bool, include_content: bool,
             tested: tuple[str, str] | None) -> LangfuseConnection:
        """`tested` is the encrypted secret and the project it opened. Without it only the switches change, and only
        while the saved address and key are still the ones the administrator saw."""
        with self.write(org_id) as session:
            item = session.get(LangfuseConnection, org_id)
            if tested is None and (item is None or (item.base_url, item.public_key) != (base_url, public_key)):
                raise ServiceError(422, SECRET_AGAIN)
            item = item or LangfuseConnection(org_id=org_id)
            if tested:
                item.base_url, item.public_key = base_url, public_key
                item.encrypted_secret, item.project_name = tested
                item.last_sent_at = item.last_error = item.last_error_at = None
            item.enabled, item.include_content = enabled, include_content
            item.revision, item.updated_at = uuid4().hex, utc_now()
            session.add(item)
            session.flush()
            session.expunge(item)
            return item

    def note(self, org_id: str, revision: str, problem: str | None) -> None:
        """How the last trace went. An answer that began before the connection changed says nothing about it."""
        now = utc_now()
        result = dict(last_error=problem, last_error_at=now) if problem else dict(
            last_sent_at=now, last_error=None, last_error_at=None)
        with self.write() as session:
            session.execute(update(LangfuseConnection).where(
                LangfuseConnection.org_id == org_id, LangfuseConnection.revision == revision).values(**result))

    def delete(self, org_id: str) -> None:
        with self.write(org_id) as session:
            if item := session.get(LangfuseConnection, org_id):
                session.delete(item)
