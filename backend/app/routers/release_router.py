from typing import Annotated

from fastapi import APIRouter, Path

from app.controllers.release_controller import ReleaseController
from app.dependencies import ORG_PREFIX, AdminOrgId, OrgId, state_dependency
from app.schemas.release import PublishRelease, ReleaseResponse

router = APIRouter(prefix=f"{ORG_PREFIX}/releases", tags=["Releases"])
Controller = Annotated[ReleaseController, state_dependency("release_controller")]


@router.get("", response_model=list[ReleaseResponse])
def list_releases(org_id: OrgId, controller: Controller):
    return controller.list(org_id)


@router.post("", response_model=ReleaseResponse, status_code=201)
def publish(org_id: AdminOrgId, controller: Controller, body: PublishRelease | None = None):
    return controller.publish(org_id, body.name if body else None)


@router.delete("/{number}", status_code=204)
def delete_release(org_id: AdminOrgId, number: Annotated[int, Path(ge=1)], controller: Controller):
    controller.delete(org_id, number)


@router.post("/{number}/live", response_model=ReleaseResponse)
def make_live(org_id: AdminOrgId, number: Annotated[int, Path(ge=1)], controller: Controller):
    return controller.make_live(org_id, number)
