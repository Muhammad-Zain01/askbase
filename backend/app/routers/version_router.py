from typing import Annotated

from fastapi import APIRouter, Path

from app.dependencies import ORG_PREFIX, AdminOrgId, OrgId
from app.http_providers import VersionControllerDep
from app.schemas.version import ChangeTools, CreateVersion, VersionResponse, VersionUpdate

router = APIRouter(prefix=f"{ORG_PREFIX}/versions", tags=["Versions"])


@router.get("", response_model=list[VersionResponse])
def list_versions(org_id: OrgId, controller: VersionControllerDep):
    return controller.list(org_id)


@router.post("", response_model=VersionResponse, status_code=201)
def create_version(org_id: AdminOrgId, controller: VersionControllerDep, body: CreateVersion):
    return controller.create(org_id, body)


@router.patch("/{number}", response_model=VersionResponse)
def update_version(org_id: AdminOrgId, number: Annotated[int, Path(ge=1)], controller: VersionControllerDep,
                   body: VersionUpdate):
    return controller.update(org_id, number, body)


@router.put("/{number}/tools", response_model=VersionResponse)
def change_version_tools(org_id: AdminOrgId, number: Annotated[int, Path(ge=1)], controller: VersionControllerDep,
                         body: ChangeTools):
    return controller.change_tools(org_id, number, body)


@router.delete("/{number}", status_code=204)
def delete_version(org_id: AdminOrgId, number: Annotated[int, Path(ge=1)], controller: VersionControllerDep):
    controller.delete(org_id, number)
