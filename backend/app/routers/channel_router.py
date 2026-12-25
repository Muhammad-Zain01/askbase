from typing import Annotated

from fastapi import APIRouter
from pydantic import Field

from app.dependencies import ORG_PREFIX, AdminOrgId
from app.http_providers import ChannelControllerDep
from app.schemas.channels import (
    ChannelAdd, ChannelResponse, ChannelTest, ChannelUpdate, ChannelVersion, GmailConnect,
    GmailCredentials, GmailTest, MetaConnect, MetaCredentials, Registration, SlackConnect, SlackCredentials, TelegramConnect,
    TelegramCredentials, TelegramTest, TwilioConnect, TwilioCredentials, WhatsAppTest,
)

router = APIRouter(prefix=f"{ORG_PREFIX}/channels", tags=["Channels"])


@router.get("", response_model=list[ChannelResponse])
def list_channels(org_id: AdminOrgId, controller: ChannelControllerDep):
    return controller.list(org_id)


@router.post("", response_model=ChannelResponse, status_code=201)
def add_channel(org_id: AdminOrgId, body: ChannelAdd, controller: ChannelControllerDep):
    return controller.add(org_id, body)


@router.post("/slack", response_model=ChannelResponse, status_code=201)
def connect_slack(org_id: AdminOrgId, body: SlackConnect, controller: ChannelControllerDep):
    return controller.connect_slack(org_id, body)


@router.post("/gmail", response_model=ChannelResponse, status_code=201)
def connect_gmail(org_id: AdminOrgId, body: GmailConnect, controller: ChannelControllerDep):
    return controller.connect_gmail(org_id, body)


@router.post("/telegram", response_model=ChannelResponse, status_code=201)
def connect_telegram(org_id: AdminOrgId, body: TelegramConnect, controller: ChannelControllerDep):
    return controller.connect_telegram(org_id, body)


@router.post("/whatsapp", response_model=ChannelResponse, status_code=201)
def connect_whatsapp(org_id: AdminOrgId, body: Annotated[MetaConnect | TwilioConnect, Field(discriminator="provider")],
                     controller: ChannelControllerDep):
    return controller.connect_whatsapp(org_id, body)


@router.patch("/{channel_id}", response_model=ChannelResponse)
def update_channel(org_id: AdminOrgId, channel_id: str, body: ChannelUpdate, controller: ChannelControllerDep):
    return controller.update(org_id, channel_id, body)


@router.delete("/{channel_id}", status_code=204)
def remove_channel(org_id: AdminOrgId, channel_id: str, controller: ChannelControllerDep):
    controller.remove(org_id, channel_id)


@router.put("/{channel_id}/version", response_model=ChannelResponse)
def set_version(org_id: AdminOrgId, channel_id: str, body: ChannelVersion, controller: ChannelControllerDep):
    return controller.set_version(org_id, channel_id, body)


@router.put("/{channel_id}/credentials", response_model=ChannelResponse)
def replace_credentials(org_id: AdminOrgId, channel_id: str,
                        body: SlackCredentials | GmailCredentials | TelegramCredentials | MetaCredentials | TwilioCredentials,
                        controller: ChannelControllerDep):
    return controller.replace_credentials(org_id, channel_id, body)


@router.put("/{channel_id}/webhook", response_model=ChannelResponse)
def relink_channel(org_id: AdminOrgId, channel_id: str, controller: ChannelControllerDep):
    return controller.relink(org_id, channel_id)


@router.post("/{channel_id}/registration", response_model=ChannelResponse)
def register_channel(org_id: AdminOrgId, channel_id: str, body: Registration, controller: ChannelControllerDep):
    return controller.register(org_id, channel_id, body)


@router.post("/{channel_id}/test", response_model=ChannelTest | GmailTest | TelegramTest | WhatsAppTest)
def test_channel(org_id: AdminOrgId, channel_id: str, controller: ChannelControllerDep):
    return controller.test(org_id, channel_id)
