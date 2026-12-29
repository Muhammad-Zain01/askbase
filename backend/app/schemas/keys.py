from typing import Annotated, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.channels import ApiKeyInput, ApiKeyResponse, ChannelKind, KeyPerson

# What a workspace key can be given: the one list. A name that is not here grants nothing, wherever it comes from.
Permission = Literal[
    "dashboard.read", "usage.read", "knowledge.read", "assistant.read", "evaluations.read", "conversations.read",
    "knowledge.write", "assistant.write", "evaluations.run", "versions.publish", "channels.manage", "knowledge.delete",
]
PERMISSIONS: tuple[Permission, ...] = get_args(Permission)


class ChannelAccess(BaseModel):
    """A channel key: one channel and nothing else."""

    kind: Literal["channel"] = "channel"
    channel_id: str
    channel_name: str
    channel_kind: ChannelKind


class AgentAccess(BaseModel):
    """A workspace key: what an agent may do in the organization, and until when."""

    kind: Literal["workspace"] = "workspace"
    permissions: list[Permission]
    # None means never.
    expires_at: str | None
    # "stopped" means that the person who made it no longer manages the organization.
    status: Literal["active", "expired", "stopped"]


class KeyEntry(ApiKeyResponse):
    access: Annotated[ChannelAccess | AgentAccess, Field(discriminator="kind")]
    # Set once the key was revoked. The record stays, so a leak can be traced; the key itself never works again.
    revoked_at: str | None
    revoked_by: KeyPerson | None


class KeyActionEntry(BaseModel):
    """One change an agent made. "started" that stays means that nobody knows how it ended."""

    id: str
    tool: str
    target: str
    status: Literal["started", "done", "failed"]
    created_at: str
    finished_at: str | None


class McpAddress(BaseModel):
    # Where an agent connects. None while ASKBASE_PUBLIC_URL is not set: then only the browser knows how the site is opened.
    address: str | None


class WorkspaceKeyInput(ApiKeyInput):
    model_config = ConfigDict(extra="forbid")
    permissions: list[Permission] = Field(min_length=1, max_length=len(PERMISSIONS))
    # None means never. It must be asked for: a request that leaves it out gets 90 days.
    expires_in_days: Literal[30, 90, 365] | None = 90

    @field_validator("permissions")
    @classmethod
    def in_order(cls, value: list[Permission]) -> list[Permission]:
        return [name for name in PERMISSIONS if name in value]
