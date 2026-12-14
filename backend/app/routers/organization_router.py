from fastapi import APIRouter

from app.dependencies import AdminAccess, CurrentUser, MemberAccess
from app.http_providers import OrganizationControllerDep
from app.schemas.organization import OrganizationCreate, OrganizationInput, OrganizationResponse

router = APIRouter(prefix="/api/v1/orgs", tags=["Organizations"])


@router.get("", response_model=list[OrganizationResponse])
def list_organizations(user: CurrentUser, controller: OrganizationControllerDep):
    return controller.list(user)


@router.post("", response_model=OrganizationResponse, status_code=201)
def create_organization(body: OrganizationCreate, user: CurrentUser, controller: OrganizationControllerDep):
    return controller.create(user, body)


@router.get("/{org_id}", response_model=OrganizationResponse)
def get_organization(access: MemberAccess, controller: OrganizationControllerDep):
    return controller.get(access)


@router.patch("/{org_id}", response_model=OrganizationResponse)
def rename_organization(access: AdminAccess, body: OrganizationInput, controller: OrganizationControllerDep):
    return controller.rename(access, body)
