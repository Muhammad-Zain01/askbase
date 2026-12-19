from sqlalchemy import func, select

from app.core.errors import ServiceError
from app.core.providers import PROVIDERS
from app.core.ids import new_id
from app.models.assistant import Assistant
from app.models.auth import Membership, User
from app.schemas.model_roles import EmbeddingProfile
from app.schemas.evaluation import EvaluationDefaults
from app.models.evaluation import EvaluationSettings
from app.models.usage import UsageCoverage
from app.models.organization import Organization, OrganizationSettings
from app.repositories.base import OrgRepository, row, utc_now
from app.repositories.channel_repository import ChannelRepository
from app.repositories.provider_repository import ProviderRepository
from app.schemas.channels import CREATED, DEFAULT_NAMES, default_config


class OrganizationRepository(OrgRepository):
    """Organizations are the tenants, so they are the one table without an `org_id` column of its own."""

    def ids(self) -> list[str]:
        with self.read() as session:
            return list(session.scalars(select(Organization.id).order_by(Organization.created_at, Organization.id)))

    def list(self, org_ids: list[str]) -> list[dict]:
        with self.read() as session:
            return [row(item) for item in session.scalars(
                select(Organization).where(Organization.id.in_(org_ids)).order_by(Organization.created_at, Organization.id))]

    def get(self, org_id: str) -> dict:
        with self.read() as session:
            item = session.get(Organization, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            return row(item)

    def bootstrap(self, *, name: str, email: str, password_hash: str, organization_name: str,
                  settings: dict, assistant: dict, encrypted_key: str,
                  embedding_key: str | None = None) -> dict:
        with self.write() as session:
            # No owner row exists to lock during first-run registration.
            session.execute(select(func.pg_advisory_xact_lock(func.hashtext("askbase.bootstrap"))))
            if session.scalar(select(func.count()).select_from(User)):
                raise ServiceError(403, "Setup is complete. Sign in to continue.")
            now = utc_now()
            owner = User(id=new_id(), name=name, email=email, password_hash=password_hash, created_at=now)
            session.add(owner)
            session.flush()
            self._create(session, organization_name, owner.id, settings, assistant, encrypted_key, embedding_key)
            return row(owner, exclude=("password_hash",))

    def create(self, name: str, owner_id: str, settings: dict, assistant: dict, encrypted_key: str,
                  embedding_key: str | None = None) -> dict:
        """Creates the organization with its settings and its assistant, which it always has, and makes its creator
        its owner."""
        with self.write() as session:
            return self._create(session, name, owner_id, settings, assistant, encrypted_key, embedding_key)

    @staticmethod
    def _create(session, name, owner_id, settings, assistant, encrypted_key, embedding_key):
        now, org_id = utc_now(), new_id()
        item = Organization(id=org_id, name=name, created_at=now, updated_at=now)
        session.add(item)
        session.flush()
        ProviderRepository.store(session, org_id, settings["provider"], encrypted_key)
        settings = {"embedding_provider": settings["provider"], **settings}
        if embedding_key is not None:
            ProviderRepository.store(session, org_id, settings["embedding_provider"], embedding_key, settings["embedding_slot"])
        settings["embedding_profile"] = EmbeddingProfile.resolve(
            settings["embedding_provider"], settings["embedding_model"]).model_dump()
        writer = settings["provider"]
        if "generator" not in PROVIDERS[writer].roles:
            writer = settings["embedding_provider"]
        evaluation = EvaluationDefaults.initial(writer)
        session.add_all([EvaluationSettings(org_id=org_id, values=evaluation.model_dump()),
                         UsageCoverage(org_id=org_id, started_at=func.now()),
                         OrganizationSettings(org_id=org_id, updated_at=now, **settings),
                         Assistant(org_id=org_id, chat_model=None, updated_at=now, **assistant),
                         *(ChannelRepository.new(org_id, kind, DEFAULT_NAMES[kind], default_config(kind)) for kind in CREATED),
                         Membership(org_id=org_id, user_id=owner_id, role="owner", is_founder=True, created_at=now)])
        return row(item)

    def rename(self, org_id: str, name: str) -> dict:
        with self.write() as session:
            item = session.get(Organization, org_id)
            if item is None:
                raise ServiceError(404, "Organization not found.")
            item.name, item.updated_at = name, utc_now()
            return row(item)
