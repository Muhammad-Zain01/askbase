from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminOrgId
from app.http_providers import AssistantControllerDep
from app.schemas.assistant import ApiKeyCreated, ApiKeyInput, ApiKeyResponse, AssistantResponse, AssistantUpdate

router = APIRouter(prefix=f"{ORG_PREFIX}/assistant", tags=["Assistant"])


@router.get("", response_model=AssistantResponse)
def get_assistant(org_id: AdminOrgId, controller: AssistantControllerDep):
    return controller.get(org_id)


@router.patch("", response_model=AssistantResponse)
def update_assistant(org_id: AdminOrgId, body: AssistantUpdate, controller: AssistantControllerDep):
    return controller.update(org_id, body)


@router.get("/keys", response_model=list[ApiKeyResponse])
def list_keys(org_id: AdminOrgId, controller: AssistantControllerDep):
    return controller.list_keys(org_id)


@router.post("/keys", response_model=ApiKeyCreated, status_code=201)
def create_key(org_id: AdminOrgId, body: ApiKeyInput, controller: AssistantControllerDep):
    return controller.create_key(org_id, body)


@router.delete("/keys/{key_id}", status_code=204)
def delete_key(org_id: AdminOrgId, key_id: str, controller: AssistantControllerDep):
    controller.delete_key(org_id, key_id)
