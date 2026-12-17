from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminOrgId
from app.http_providers import ChannelControllerDep
from app.schemas.channels import ApiKeyCreated, ApiKeyInput, ChannelKind, ChannelRelease, ChannelResponse, ChannelTest, ChannelUpdate, SlackConnect

router = APIRouter(prefix=f"{ORG_PREFIX}/channels", tags=["Channels"])


@router.get("", response_model=list[ChannelResponse])
def list_channels(org_id: AdminOrgId, controller: ChannelControllerDep):
    return controller.list(org_id)


@router.post("/api/keys", response_model=ApiKeyCreated, status_code=201)
def create_key(org_id: AdminOrgId, body: ApiKeyInput, controller: ChannelControllerDep):
    return controller.create_key(org_id, body)


@router.delete("/api/keys/{key_id}", status_code=204)
def delete_key(org_id: AdminOrgId, key_id: str, controller: ChannelControllerDep):
    controller.delete_key(org_id, key_id)


@router.post("/slack", response_model=ChannelResponse, status_code=201)
def connect_slack(org_id: AdminOrgId, body: SlackConnect, controller: ChannelControllerDep):
    return controller.connect_slack(org_id, body)


@router.delete("/slack", status_code=204)
def disconnect_slack(org_id: AdminOrgId, controller: ChannelControllerDep):
    controller.disconnect(org_id, "slack")


@router.post("/slack/test", response_model=ChannelTest)
def test_slack(org_id: AdminOrgId, controller: ChannelControllerDep):
    return controller.test(org_id, "slack")


@router.patch("/{kind}", response_model=ChannelResponse)
def update_channel(org_id: AdminOrgId, kind: ChannelKind, body: ChannelUpdate, controller: ChannelControllerDep):
    return controller.update(org_id, kind, body)


@router.put("/{kind}/release", response_model=ChannelResponse)
def set_release(org_id: AdminOrgId, kind: ChannelKind, body: ChannelRelease, controller: ChannelControllerDep):
    return controller.set_release(org_id, kind, body)

