from typing import Literal

from pydantic import BaseModel

from app.schemas.channels import ApiKeyResponse, ChannelKind, KeyPerson


class ChannelAccess(BaseModel):
    """What a key can reach. `kind` says how to read the rest, so another kind of access can be added beside it."""

    kind: Literal["channel"] = "channel"
    channel_id: str
    channel_name: str
    channel_kind: ChannelKind


class KeyEntry(ApiKeyResponse):
    access: ChannelAccess
    # Set once the key was revoked. The record stays, so a leak can be traced; the key itself never works again.
    revoked_at: str | None
    revoked_by: KeyPerson | None
