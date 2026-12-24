from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminAccess, AdminOrgId
from app.http_providers import KeysDep
from app.schemas.channels import ApiKeyCreated, ApiKeyInput
from app.schemas.keys import KeyEntry

router = APIRouter(prefix=ORG_PREFIX, tags=["API keys"])


@router.get("/keys")
def list_keys(org_id: AdminOrgId, keys: KeysDep) -> list[KeyEntry]:
    return keys.list(org_id)


@router.post("/channels/{channel_id}/keys", status_code=201)
def create_key(access: AdminAccess, channel_id: str, body: ApiKeyInput, keys: KeysDep) -> ApiKeyCreated:
    return keys.create(access.org_id, access.user["id"], channel_id, body.name)


@router.delete("/channels/{channel_id}/keys/{key_id}", status_code=204)
def revoke_key(access: AdminAccess, channel_id: str, key_id: str, keys: KeysDep):
    keys.revoke(access.org_id, access.user["id"], channel_id, key_id)
