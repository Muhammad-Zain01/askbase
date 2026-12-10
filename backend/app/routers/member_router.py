from typing import Annotated

from fastapi import APIRouter

from app.controllers.member_controller import MemberController
from app.dependencies import ORG_PREFIX, AdminAccess, MemberAccess, OrgId, state_dependency
from app.schemas.auth import AddMemberInput, MemberResponse, RoleInput

router = APIRouter(prefix=ORG_PREFIX, tags=["Members"])
Controller = Annotated[MemberController, state_dependency("member_controller")]


@router.get("/members", response_model=list[MemberResponse])
def list_members(org_id: OrgId, controller: Controller):
    return controller.members_of(org_id)


@router.patch("/members/{user_id}", status_code=204)
def change_role(access: AdminAccess, user_id: str, body: RoleInput, controller: Controller):
    controller.change_role(access, user_id, body)


@router.delete("/members/{user_id}", status_code=204)
def remove_member(access: MemberAccess, user_id: str, controller: Controller):
    controller.remove(access, user_id)


@router.post("/members", response_model=MemberResponse, status_code=201)
def add_member(access: AdminAccess, body: AddMemberInput, controller: Controller):
    return controller.add(access, body)
