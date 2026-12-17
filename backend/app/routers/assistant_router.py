from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminOrgId
from app.http_providers import AssistantControllerDep
from app.schemas.assistant import AssistantResponse, AssistantUpdate

router = APIRouter(prefix=f"{ORG_PREFIX}/assistant", tags=["Assistant"])


@router.get("", response_model=AssistantResponse)
def get_assistant(org_id: AdminOrgId, controller: AssistantControllerDep):
    return controller.get(org_id)


@router.patch("", response_model=AssistantResponse)
def update_assistant(org_id: AdminOrgId, body: AssistantUpdate, controller: AssistantControllerDep):
    return controller.update(org_id, body)
