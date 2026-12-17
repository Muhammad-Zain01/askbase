import re
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_ORIGINS = 20

MAX_ALLOWED_USERS = 50
# A Slack member id: "U" or "W" and capital letters or digits.
SLACK_USER = re.compile(r"[UW][A-Z0-9]{8,14}")

ChannelKind = Literal["web", "api", "slack"]
# Created with the organization, then those a person connects. This is the order the page lists them.
CREATED: tuple[ChannelKind, ...] = ("web", "api")
CONNECTED: tuple[ChannelKind, ...] = ("slack",)
KINDS: tuple[ChannelKind, ...] = (*CREATED, *CONNECTED)
ChannelStatus = Literal["off", "setup", "attention", "connected"]


def normalize_origin(value: str) -> str:
    """`https://example.com` or `http://localhost:3000`: a scheme, a host and an optional port, nothing else."""
    try:
        parts = urlsplit(value.strip())
        _ = parts.port  # Validate the port before returning the origin.
    except ValueError:
        raise ValueError("Enter a website origin such as https://example.com.") from None
    if (parts.scheme not in ("http", "https") or not parts.hostname
            or parts.path not in ("", "/") or parts.query or parts.fragment or parts.username or parts.password):
        raise ValueError("Enter a website origin such as https://example.com.")
    return f"{parts.scheme}://{parts.netloc.lower()}"


class WebConfig(BaseModel):
    """The websites that may embed the widget. The hosted page itself is always allowed on this site."""

    model_config = ConfigDict(extra="forbid")
    allowed_origins: list[str] = Field(default_factory=list, max_length=MAX_ORIGINS)

    @field_validator("allowed_origins")
    @classmethod
    def clean_origins(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(normalize_origin(origin) for origin in value))


class ApiConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")


def clean_users(value: list[str]) -> list[str]:
    users = list(dict.fromkeys(user.strip() for user in value))
    if not all(SLACK_USER.fullmatch(user) for user in users):
        raise ValueError("Enter Slack member ids such as U012ABCDEF.")
    return users


class SlackConfig(BaseModel):
    """The Slack members the assistant answers. Everyone else is ignored."""

    model_config = ConfigDict(extra="forbid")
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_users(value)


class SlackConnect(SlackConfig):
    """Both secrets are write-only: stored encrypted and never returned."""

    bot_token: str = Field(min_length=1, max_length=300)
    signing_secret: str = Field(min_length=1, max_length=200)

    @field_validator("bot_token", "signing_secret")
    @classmethod
    def clean_secret(cls, value: str) -> str:
        value = value.strip()
        if not value or any(character.isspace() for character in value):
            raise ValueError("Paste the value from your Slack app without spaces.")
        return value

    @field_validator("bot_token")
    @classmethod
    def bot_token_shape(cls, value: str) -> str:
        if not value.startswith("xoxb-"):
            raise ValueError("Use the Bot User OAuth Token, which starts with xoxb-.")
        return value


CONFIGS: dict[str, type[BaseModel]] = {"web": WebConfig, "api": ApiConfig, "slack": SlackConfig}


def default_config(kind: str) -> dict:
    return CONFIGS[kind]().model_dump()


class ChannelUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool | None = None
    # Validated against the channel's own kind by the service.
    config: dict | None = None

    @field_validator("enabled", "config")
    @classmethod
    def not_null(cls, value):
        if value is None:
            raise ValueError("This setting cannot be null.")
        return value


class ChannelRelease(BaseModel):
    """`release` is required: null means follow the latest release, and leaving it out must not mean that."""

    model_config = ConfigDict(extra="forbid")
    release: int | None = Field(ge=1)


class ApiKeyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a name for the key.")
        return value


class ApiKeyResponse(BaseModel):
    id: str
    name: str
    prefix: str
    created_at: str


class ApiKeyCreated(ApiKeyResponse):
    # The only time the key is ever shown.
    key: str


class ChannelResponse(BaseModel):
    kind: ChannelKind
    enabled: bool
    status: ChannelStatus
    config: dict
    # The response API's keys, so opening its drawer needs no request. None for other kinds.
    keys: list[ApiKeyResponse] | None = None
    updated_at: str | None
    # The last failure of a test or a reply, for a channel that needs attention.
    error: str | None = None
    # Slack's event URL. None until Slack is connected, and while ASKBASE_PUBLIC_URL is not set.
    webhook_url: str | None = None
    # The pinned release number, or None while the channel follows the latest release.
    release_pin: int | None
    # The release the channel serves now: the pin, or the newest release. None before the first publication.
    release: int | None


class ChannelTest(BaseModel):
    """Who the connection answers as, as the provider reports it."""

    team: str
    bot: str
