import hashlib
import json

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.errors import ServiceError
from app.models.evaluation import EvaluationTool, EvaluationWrite
from app.models.tools import DraftConnector
from app.repositories.base import OrgRepository, row, utc_now


def connection_hash(item: DraftConnector, name: str) -> str:
    """Changes with the definition of an operation, its address and its saved key. The stored key is encrypted anew each
    time, so saving any key counts as another one: AskBase cannot tell which account a key belongs to."""
    parts = [item.definitions[name], item.url, item.encrypted_headers]
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()


class EvaluationToolRepository(OrgRepository):
    """What tests do with each tool, and which questions of a run may have made a real change."""

    def saved(self, org_id: str) -> dict[str, dict]:
        with self.read() as session:
            return {item.key: row(item, exclude={"org_id"}) for item in session.scalars(
                select(EvaluationTool).where(EvaluationTool.org_id == org_id))}

    def get(self, org_id: str, key: str) -> dict | None:
        with self.read() as session:
            item = session.get(EvaluationTool, (org_id, key))
            return row(item, exclude={"org_id"}) if item else None

    def save(self, org_id: str, key: str, mode: str, reply: str | None, changing: tuple[str, str] | None = None) -> None:
        """`changing` is the connector and operation of a tool that changes data. It is bound to what they are now."""
        with self.write(org_id) as session:
            bound = None
            if changing and mode == "real":
                item = session.get(DraftConnector, (org_id, changing[0]))
                if item is None or changing[1] not in item.definitions:
                    raise ServiceError(404, "Tool not found.")
                bound = connection_hash(item, changing[1])
            session.merge(EvaluationTool(org_id=org_id, key=key, mode=mode, reply=reply, connection_hash=bound, updated_at=utc_now()))

    def remember_change(self, org_id: str, run_id: str, question_id: str) -> None:
        """A second change of the same question changes nothing here."""
        with self.write() as session:
            session.execute(insert(EvaluationWrite).values(
                org_id=org_id, run_id=run_id, question_id=question_id, created_at=utc_now()).on_conflict_do_nothing())

    def changed(self, org_id: str, run_id: str) -> set[str]:
        """The questions of a run that may have made a real change."""
        with self.read() as session:
            return set(session.scalars(select(EvaluationWrite.question_id).where(
                EvaluationWrite.org_id == org_id, EvaluationWrite.run_id == run_id)))
