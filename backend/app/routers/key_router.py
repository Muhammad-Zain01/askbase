from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminAccess, AdminOrgId, OwnerAccess
from app.http_providers import ConfigDep, KeysDep
from app.schemas.channels import ApiKeyCreated, ApiKeyInput
from app.schemas.keys import KeyActionEntry, KeyEntry, McpAddress, WorkspaceKeyInput

router = APIRouter(prefix=ORG_PREFIX, tags=["API keys"])


@router.get("/keys")
def list_keys(org_id: AdminOrgId, keys: KeysDep) -> list[KeyEntry]:
    return keys.list(org_id)


@router.get("/mcp")
def get_mcp_address(org_id: AdminOrgId, config: ConfigDep) -> McpAddress:
    return McpAddress(address=f"{config.public_url}/mcp" if config.public_url else None)


@router.post("/keys", status_code=201)
def create_workspace_key(access: OwnerAccess, body: WorkspaceKeyInput, keys: KeysDep) -> ApiKeyCreated:
    return keys.create_workspace(access.org_id, access.user["id"], body)


@router.get("/keys/{key_id}/changes")
def list_key_changes(org_id: AdminOrgId, key_id: str, keys: KeysDep) -> list[KeyActionEntry]:
    return keys.changes(org_id, key_id)


@router.delete("/keys/{key_id}", status_code=204)
def revoke_workspace_key(access: AdminAccess, key_id: str, keys: KeysDep):
    keys.revoke(access.org_id, access.user["id"], key_id)


@router.post("/channels/{channel_id}/keys", status_code=201)
def create_key(access: AdminAccess, channel_id: str, body: ApiKeyInput, keys: KeysDep) -> ApiKeyCreated:
    return keys.create(access.org_id, access.user["id"], channel_id, body.name)


@router.delete("/channels/{channel_id}/keys/{key_id}", status_code=204)
def revoke_key(access: AdminAccess, channel_id: str, key_id: str, keys: KeysDep):
    keys.revoke(access.org_id, access.user["id"], key_id, channel_id)
