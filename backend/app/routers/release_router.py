from typing import Annotated

from fastapi import APIRouter, Path

from app.dependencies import ORG_PREFIX, AdminOrgId, OrgId
from app.http_providers import ReleaseControllerDep
from app.schemas.release import PublishRelease, ReleaseResponse

router = APIRouter(prefix=f"{ORG_PREFIX}/releases", tags=["Releases"])


@router.get("", response_model=list[ReleaseResponse])
def list_releases(org_id: OrgId, controller: ReleaseControllerDep):
    return controller.list(org_id)


@router.post("", response_model=ReleaseResponse, status_code=201)
def publish(org_id: AdminOrgId, controller: ReleaseControllerDep, body: PublishRelease | None = None):
    return controller.publish(org_id, body.name if body else None)


@router.delete("/{number}", status_code=204)
def delete_release(org_id: AdminOrgId, number: Annotated[int, Path(ge=1)], controller: ReleaseControllerDep):
    controller.delete(org_id, number)


@router.post("/{number}/live", response_model=ReleaseResponse)
def make_live(org_id: AdminOrgId, number: Annotated[int, Path(ge=1)], controller: ReleaseControllerDep):
    return controller.make_live(org_id, number)
