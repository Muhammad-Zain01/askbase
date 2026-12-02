from typing import Annotated
from fastapi import APIRouter, Depends
from app.controllers.settings_controller import SettingsController
from app.dependencies import get_settings_controller
from app.schemas.settings import SettingsResponse, SettingsUpdate

router = APIRouter(prefix="/api/settings", tags=["Settings"])
Controller = Annotated[SettingsController, Depends(get_settings_controller)]


@router.get("", response_model=SettingsResponse)
def get_settings(controller: Controller):
    return controller.get()


@router.patch("", response_model=SettingsResponse)
def update_settings(body: SettingsUpdate, controller: Controller):
    return controller.update(body)
