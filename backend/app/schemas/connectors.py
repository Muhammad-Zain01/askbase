from typing import Annotated, ClassVar, Literal

from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    SecretStr,
    StrictBool,
    field_validator,
    model_validator,
)

from app.services.website_crawler import normalize_url
from app.tools.local_services import local_address
from app.tools import api_request

Parameter = Annotated[str, Field(pattern=r"^[a-zA-Z][a-zA-Z0-9_]{0,39}$")]
# A body parameter may name a place inside an object, such as `name.firstName`.
BodyParameter = Annotated[str, Field(max_length=40, pattern=r"^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)*$")]
Scalar = str | int | float | bool
DataType = Literal["string", "integer", "number", "boolean"]
Method = Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
HeaderName = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9-]{0,39}$")]


class StrictInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class ToolInstructions(StrictInput):
    # The longest key is a 128-character Python operation ID prefixed by "python.".
    name: str = Field(min_length=1, max_length=135)
    text: str = Field(max_length=400)

    @field_validator("text")
    @classmethod
    def clean(cls, text):
        if any(ord(c) < 32 and c not in "\t\r\n" for c in text):
            raise ValueError("Use plain text for tool instructions.")
        return text.strip()


class RemoteInstructions(ToolInstructions):
    revision: str = Field(pattern="^[a-f0-9]{32}$")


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
    """New secret headers for a connection that stays as it is."""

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
        if not (value.startswith("https://") or local_address(value)) or "?" in value or "#" in value:
            raise ValueError("Enter a public HTTPS endpoint without query parameters or fragments.")
        host = (urlsplit(value).hostname or "").lower().rstrip(".")
        if any(host == d or host.endswith("." + d) for d in ("supabase.com", "supabase.co", "supabase.net")):
            raise ValueError("Supabase projects cannot be connected this way yet.")
        return cls.fixed(value)

    @staticmethod
    def fixed(value: str) -> str:
        return normalize_url(value)



class ApiInput(ConnectionInput):
    # A new read is tried once with sample values. A saved edit sends nothing: its test panel does.
    tried: ClassVar[bool] = True
    """A Custom API operation. The URL is a template: `{name}` only as a whole path segment. Every parameter goes to
    exactly one place, the path, the query or the JSON body, and a write is never sent while connecting."""

    kind: Literal["api"]
    method: Method = "GET"
    description: str = Field(min_length=3, max_length=400)
    parameters: dict[BodyParameter, DataType] = Field(max_length=12)
    query: list[Parameter] = Field(default_factory=list, max_length=12)
    body: list[BodyParameter] = Field(default_factory=list, max_length=12)
    # Sent only when the user states a value.
    optional: list[BodyParameter] = Field(default_factory=list, max_length=12)
    # `*` alone shares the whole reply.
    fields: list[Parameter | Literal["*"]] = Field(min_length=1, max_length=20)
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
        if len({name.replace(".", "_") for name in places}) != len(places):
            raise ValueError("Names such as name.first and name_first are too alike. Rename one.")
        if self.body and self.method not in api_request.BODY_METHODS:
            raise ValueError("Only POST, PUT and PATCH send a body.")
        if not set(self.optional) <= self.parameters.keys() - set(self.path):
            raise ValueError("Only a query or body parameter can be optional. The URL needs its path values.")
        if "*" in self.fields and len(self.fields) > 1:
            raise ValueError("Use * on its own to share the whole reply, or name the fields.")
        if any("." in name and name not in self.body for name in places):
            raise ValueError("Only a body parameter can use a dot, such as name.firstName.")
        if any(other.startswith(name + ".") for name in self.body for other in self.body):
            raise ValueError("A body parameter cannot be both a value and an object, such as name and name.firstName.")
        if self.method != "GET" and "boolean" in self.parameters.values():
            # A yes or no is never a word the user wrote, so the model would be choosing it alone.
            raise ValueError("A write takes no true or false parameter. Use a text or number the user states.")
        if self.method == "GET" and self.tried:
            if not self.parameters.keys() - set(self.optional) <= self.sample.keys() <= self.parameters.keys():
                raise ValueError("Enter a sample for each parameter.")
        elif self.sample:
            raise ValueError("A write is not sent while connecting, so it takes no sample values.")
        return self


class ApiUpdate(ApiInput):
    """An edit of a saved connection. `keep` names the secret headers whose saved values stay; `headers` holds the
    new ones. The values are never returned, so they can only be kept or typed again."""

    tried: ClassVar[bool] = False
    revision: str = Field(max_length=64)
    keep: list[str] = Field(default_factory=list, max_length=5)


class AppInput(StrictInput):
    """An app's address and key. The key is tested before it is saved and never returned. An app with one fixed address
    takes the key alone."""

    url: str | None = Field(default=None, min_length=1, max_length=300)
    api_key: Annotated[SecretStr, Field(min_length=1, max_length=2048), AfterValidator(bearer_token)]

    @field_validator("url")
    @classmethod
    def origin(cls, value):
        if value is None:
            return None
        parts = urlsplit(value.strip())
        if parts.path.strip("/") or "?" in value or "#" in value or "@" in parts.netloc:
            raise ValueError("Enter the base URL only, such as https://crm.example.com.")
        origin = f"{parts.scheme}://{parts.netloc}".lower()
        if local_address(origin):
            return origin
        if parts.scheme != "https":
            raise ValueError("Use an address that starts with https://, or one listed in ASKBASE_LOCAL_SERVICES.")
        return normalize_url(origin).rstrip("/")


class AppConnection(BaseModel):
    """What the key can read, by kind of record."""

    reach: dict[str, bool]


class TestInput(StrictInput):
    # Which tool to run, for an app that has several.
    name: str | None = Field(default=None, max_length=128)
    args: dict[BodyParameter, Scalar] = Field(default_factory=dict, max_length=12)
    # The record a delete found, sent back by the person who pressed Delete on it.
    confirm: dict[str, str] | None = Field(default=None, max_length=12)


class TestResult(BaseModel):
    """One manual call: what was sent without its headers, what came back, and what the assistant would be given."""

    sent: dict[str, JsonValue]
    status: int
    reply: JsonValue
    shared: JsonValue
    problem: str | None
    # The record a delete would remove. Nothing is deleted until the same test is sent again with it.
    confirm: dict[str, str] | None = None


class KnowledgeTest(StrictInput):
    query: str = Field(min_length=1, max_length=1000)


class WebTest(StrictInput):
    provider: str = Field(max_length=40)
    capability: str = Field(max_length=40)
    value: str = Field(min_length=2, max_length=1000)


class ToolOutput(BaseModel):
    """What one manual run of a built-in tool returned."""

    results: JsonValue


class RemoteTool(BaseModel):
    name: str
    method: Method | None
    instructions: str = ""
    model_name: str
    description: str
    parameters: dict
    enabled: bool
    changed: bool
    # Set for an app's tools: what people see, the kind of record, and who may use it.
    label: str | None = None
    group: str | None = None
    audience: Literal["workspace", "optional", "draft"] | None = None


class ConnectorView(BaseModel):
    id: str
    revision: str
    name: str
    url: str
    kind: Literal["api", "twenty", "monid"]
    fields: list[str]
    headers: list[str]
    query: list[str]
    body: list[str]
    # How many tools this release has for the app that the connection does not list yet.
    new_tools: int = 0
    tools: list[RemoteTool]


class ConnectionResult(BaseModel):
    connector: ConnectorView
    preview: JsonValue
