from app.core.security import hash_password
from app.repositories.auth_repository import MemberRepository
from app.repositories.organization_repository import OrganizationRepository
from app.schemas.auth import RegisterInput
from app.schemas.organization import OrganizationCreate, OrganizationResponse
from app.services.assistant_service import AssistantService
from app.services.settings_service import SettingsService


class OrganizationService:
    def __init__(self, repository: OrganizationRepository, members: MemberRepository, settings: SettingsService,
                 assistants: AssistantService):
        self.repository = repository
        self.members = members
        self.settings = settings
        self.assistants = assistants

    def list(self, user_id: str) -> list[OrganizationResponse]:
        """The organizations the user belongs to: nobody sees another organization exists."""
        roles = self.members.roles_of(user_id)
        return [OrganizationResponse(**item, role=roles[item["id"]]) for item in self.repository.list(list(roles))]

    def get(self, access) -> OrganizationResponse:
        return OrganizationResponse(**self.repository.get(access.org_id), role=access.role)

    def create(self, user_id: str, body: OrganizationCreate) -> OrganizationResponse:
        values, encrypted_key, embedding_key = self.settings.prepare_setup(body.settings)
        item = self.repository.create(body.name, user_id, values, self.assistants.new_assistant(), encrypted_key, embedding_key)
        return OrganizationResponse(**item, role="owner")

    def bootstrap(self, body: RegisterInput) -> dict:
        values, encrypted_key, embedding_key = self.settings.prepare_setup(body.organization.settings)
        return self.repository.bootstrap(name=body.name, email=body.email, password_hash=hash_password(body.password),
                                         organization_name=body.organization.name, settings=values,
                                         assistant=self.assistants.new_assistant(), encrypted_key=encrypted_key,
                                         embedding_key=embedding_key)

    def rename(self, access, name: str) -> OrganizationResponse:
        return OrganizationResponse(**self.repository.rename(access.org_id, name), role=access.role)
