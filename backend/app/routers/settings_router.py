from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminOrgId, OrgId
from app.http_providers import SettingsControllerDep
from app.schemas.settings import ProviderTest, SettingsResponse, SettingsUpdate

router = APIRouter(prefix=f"{ORG_PREFIX}/settings", tags=["Settings"])


@router.get("", response_model=SettingsResponse)
def get_settings(org_id: OrgId, controller: SettingsControllerDep):
    return controller.get(org_id)


@router.post("/test", status_code=204)
def test_provider(org_id: AdminOrgId, body: ProviderTest, controller: SettingsControllerDep):
    controller.test(org_id, body)


@router.patch("", response_model=SettingsResponse)
def update_settings(org_id: AdminOrgId, body: SettingsUpdate, controller: SettingsControllerDep):
    return controller.update(org_id, body)
