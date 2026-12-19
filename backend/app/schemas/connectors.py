from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StrictBool,
    field_validator,
    model_validator,
)

from app.services.website_crawler import normalize_url
from app.tools import api_request

Parameter = Annotated[str, Field(pattern=r"^[a-zA-Z][a-zA-Z0-9_]{0,39}$")]
Scalar = str | int | float | bool
DataType = Literal["string", "integer", "number", "boolean"]
Method = Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
HeaderName = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9-]{0,39}$")]


class StrictInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class DraftSwitch(StrictInput):
    name: str = Field(min_length=1, max_length=128)
    enabled: StrictBool


class RemoteSwitch(DraftSwitch):
    reviewed: StrictBool = False
    revision: str = Field(pattern="^[a-f0-9]{32}$")


def printable(value: SecretStr) -> bool:
    """A secret as sent in a header: visible ASCII only, so it can neither split a line nor smuggle another header."""
    return all("!" <= c <= "~" for c in value.get_secret_value())


def bearer_token(value: SecretStr | None) -> SecretStr | None:
    if value and not printable(value):
        raise ValueError("Enter a valid bearer token.")
    return value


def secret_headers(value: dict[str, SecretStr]) -> dict[str, SecretStr]:
    lowered = [name.lower() for name in value]
    if len(set(lowered)) != len(lowered) or set(lowered) & api_request.RESERVED_HEADERS:
        raise ValueError("Use each header once, and not one the client sets itself.")
    for name, secret in value.items():
        # Authorization alone may name a scheme before its value, as in `Bearer x`.
        parts = secret.get_secret_value().split(" ", 1) if name.lower() == "authorization" else [secret.get_secret_value()]
        if not all(part and printable(SecretStr(part)) for part in parts):
            raise ValueError("Enter a valid header value.")
    return value


Token = Annotated[SecretStr | None, Field(min_length=1, max_length=2048), AfterValidator(bearer_token)]
SecretHeaders = Annotated[
    dict[HeaderName, Annotated[SecretStr, Field(min_length=1, max_length=2048)]],
    Field(max_length=5), AfterValidator(secret_headers),
]


class CredentialsInput(StrictInput):
    """New secrets for a connection that stays as it is: an MCP server's bearer token, or a Custom API's headers."""

    token: Token = None
    headers: SecretHeaders = Field(default_factory=dict)


class ConnectionInput(StrictInput):
    name: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 ._()-]{0,47}$")
    url: str = Field(max_length=1000)
    shared: StrictBool

    @field_validator("shared")
    @classmethod
    def shared_only(cls, value):
        if not value:
            raise ValueError("Use only a shared service authorized for the whole organization.")
        return value

    @field_validator("url")
    @classmethod
    def endpoint(cls, value):
        if not value.startswith("https://") or "?" in value or "#" in value:
            raise ValueError("Enter a public HTTPS endpoint without query parameters or fragments.")
        return cls.fixed(value)

    @staticmethod
    def fixed(value: str) -> str:
        return normalize_url(value)


class SupabaseInput(ConnectionInput):
    kind: Literal["supabase"]
    binding: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,64}$")
    token: SecretStr = Field(min_length=68, max_length=68)

    @staticmethod
    def fixed(value):
        import re
        if not re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co/?", value):
            raise ValueError("Use the hosted Supabase project origin.")
        return value.rstrip("/")


class McpInput(ConnectionInput):
    kind: Literal["mcp"]
    token: Token = None


class ApiInput(ConnectionInput):
    """A Custom API operation. The URL is a template: `{name}` only as a whole path segment. Every parameter goes to
    exactly one place, the path, the query or the JSON body, and a write is never sent while connecting."""

    kind: Literal["api"]
    method: Method = "GET"
    description: str = Field(min_length=3, max_length=400)
    parameters: dict[Parameter, DataType] = Field(max_length=12)
    query: list[Parameter] = Field(default_factory=list, max_length=12)
    body: list[Parameter] = Field(default_factory=list, max_length=12)
    fields: list[Parameter] = Field(min_length=1, max_length=20)
    sample: dict[Parameter, Scalar] = Field(default_factory=dict, max_length=12)
    headers: SecretHeaders = Field(default_factory=dict)

    @staticmethod
    def fixed(value: str) -> str:
        return api_request.template(value)[0]

    @field_validator("description")
    @classmethod
    def purpose(cls, value):
        if len(value.strip()) < 3:
            raise ValueError("Describe when the assistant should use this tool.")
        return value.strip()

    @property
    def path(self) -> list[str]:
        return api_request.template(self.url)[1]

    @model_validator(mode="after")
    def check_parameters(self):
        places = [*self.path, *self.query, *self.body]
        if len(set(self.fields)) != len(self.fields) or len(set(places)) != len(places) or set(places) != self.parameters.keys():
            raise ValueError("Send each parameter in exactly one place: the path, the query or the body.")
        if self.body and self.method not in api_request.BODY_METHODS:
            raise ValueError("Only POST, PUT and PATCH send a body.")
        if self.method != "GET" and "boolean" in self.parameters.values():
            # A yes or no is never a word the user wrote, so the model would be choosing it alone.
            raise ValueError("A write takes no true or false parameter. Use a text or number the user states.")
        if self.method == "GET":
            if self.sample.keys() != self.parameters.keys():
                raise ValueError("Enter a sample for each parameter.")
        elif self.sample:
            raise ValueError("A write is not sent while connecting, so it takes no sample values.")
        return self


class RemoteTool(BaseModel):
    label: str | None = None
    effect: Literal["read", "write"] | None = None
    action: str | None = None
    review: str | None = None
    stale: bool = False
    held: bool = False
    destination: str | None = None
    channels: list[str] = Field(default_factory=list)
    members: bool = False
    name: str
    method: Method | None
    model_name: str
    description: str
    parameters: dict
    enabled: bool
    changed: bool


class ConnectorView(BaseModel):
    id: str
    revision: str
    name: str
    url: str
    kind: Literal["api", "mcp", "supabase"]
    object_count: int | None = None
    offline: bool = False
    suspended: bool = False
    fields: list[str]
    headers: list[str]
    tools: list[RemoteTool]


class ConnectionResult(BaseModel):
    connector: ConnectorView
    preview: dict[str, Scalar] | None
