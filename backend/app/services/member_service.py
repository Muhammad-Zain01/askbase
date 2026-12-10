from app.core.errors import ServiceError
from app.core.security import hash_password
from app.repositories.auth_repository import MemberRepository
from app.schemas.auth import AddMemberInput, MemberResponse


class MemberService:
    """Direct account provisioning and organization membership management."""

    def __init__(self, members: MemberRepository):
        self.members = members

    def role_in(self, org_id: str, user_id: str) -> str:
        role = self.members.role_of(org_id, user_id)
        if role is None:
            raise ServiceError(404, "Organization not found.")
        return role

    def members_of(self, org_id: str) -> list[MemberResponse]:
        return [MemberResponse(**item) for item in self.members.members(org_id)]

    def add(self, org_id: str, actor_id: str, body: AddMemberInput) -> MemberResponse:
        password_hash = hash_password(body.password) if body.password else None
        return MemberResponse(**self.members.add_account(org_id, actor_id, body.email, password_hash))

    def change_role(self, org_id: str, actor_id: str, user_id: str, role: str) -> None:
        self.members.change_membership(org_id, actor_id, user_id, role)

    def remove(self, org_id: str, actor_id: str, user_id: str) -> None:
        self.members.change_membership(org_id, actor_id, user_id, None)
