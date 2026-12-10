from typing import Annotated

from fastapi import APIRouter

from app.controllers.organization_controller import OrganizationController
from app.dependencies import AdminAccess, CurrentUser, MemberAccess, state_dependency
from app.schemas.organization import OrganizationCreate, OrganizationInput, OrganizationResponse

router = APIRouter(prefix="/api/v1/orgs", tags=["Organizations"])
Controller = Annotated[OrganizationController, state_dependency("organization_controller")]


@router.get("", response_model=list[OrganizationResponse])
def list_organizations(user: CurrentUser, controller: Controller):
    return controller.list(user)


@router.post("", response_model=OrganizationResponse, status_code=201)
def create_organization(body: OrganizationCreate, user: CurrentUser, controller: Controller):
    return controller.create(user, body)


@router.get("/{org_id}", response_model=OrganizationResponse)
def get_organization(access: MemberAccess, controller: Controller):
    return controller.get(access)


@router.patch("/{org_id}", response_model=OrganizationResponse)
def rename_organization(access: AdminAccess, body: OrganizationInput, controller: Controller):
    return controller.rename(access, body)
