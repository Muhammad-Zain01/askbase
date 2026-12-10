from typing import Annotated

from fastapi import APIRouter

from app.controllers.settings_controller import SettingsController
from app.dependencies import ORG_PREFIX, AdminOrgId, OrgId, state_dependency
from app.schemas.settings import SettingsResponse, SettingsUpdate

router = APIRouter(prefix=f"{ORG_PREFIX}/settings", tags=["Settings"])
Controller = Annotated[SettingsController, state_dependency("settings_controller")]


@router.get("", response_model=SettingsResponse)
def get_settings(org_id: OrgId, controller: Controller):
    return controller.get(org_id)


@router.patch("", response_model=SettingsResponse)
def update_settings(org_id: AdminOrgId, body: SettingsUpdate, controller: Controller):
    return controller.update(org_id, body)
