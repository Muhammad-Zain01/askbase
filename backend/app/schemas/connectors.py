from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StrictBool,
    field_validator,
    model_validator,
)

from app.services.website_crawler import normalize_url

Parameter = Annotated[str, Field(pattern=r"^[a-zA-Z][a-zA-Z0-9_]{0,39}$")]
Scalar = str | int | float | bool
DataType = Literal["string", "integer", "number", "boolean"]


class StrictInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class DraftSwitch(StrictInput):
    name: str = Field(min_length=1, max_length=128)
    enabled: StrictBool


class RemoteSwitch(DraftSwitch):
    reviewed: StrictBool = False
    revision: str = Field(pattern="^[a-f0-9]{32}$")


class ConnectionInput(StrictInput):
    name: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 ._()-]{0,47}$")
    url: str = Field(max_length=1000)
    token: SecretStr | None = Field(None, min_length=1, max_length=2048)
    shared_read_only: StrictBool

    @field_validator("shared_read_only")
    @classmethod
    def shared_only(cls, value):
        if not value:
            raise ValueError("Use only a shared, read-only service authorized for the whole organization.")
        return value

    @field_validator("token")
    @classmethod
    def valid_token(cls, value):
        if value and any(not "!" <= c <= "~" for c in value.get_secret_value()):
            raise ValueError("Enter a valid bearer token.")
        return value

    @field_validator("url")
    @classmethod
    def endpoint(cls, value):
        if not value.startswith("https://") or "?" in value or "#" in value:
            raise ValueError("Enter a public HTTPS endpoint without query parameters or fragments.")
        return normalize_url(value)


class McpInput(ConnectionInput):
    kind: Literal["mcp"]


class ApiInput(ConnectionInput):
    kind: Literal["api"]
    description: str = Field(min_length=3, max_length=400)
    parameters: dict[Parameter, DataType] = Field(max_length=12)
    fields: list[Parameter] = Field(min_length=1, max_length=20)
    sample: dict[Parameter, Scalar] = Field(max_length=12)

    @field_validator("description")
    @classmethod
    def purpose(cls, value):
        if len(value.strip()) < 3:
            raise ValueError("Describe when the assistant should use this tool.")
        return value.strip()

    @model_validator(mode="after")
    def check_parameters(self):
        if self.sample.keys() != self.parameters.keys() or len(set(self.fields)) != len(self.fields):
            raise ValueError("Enter a sample for each parameter and list each response field once.")
        return self


class RemoteTool(BaseModel):
    name: str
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
    kind: Literal["api", "mcp"]
    fields: list[str]
    tools: list[RemoteTool]


class ConnectionResult(BaseModel):
    connector: ConnectorView
    preview: dict[str, Scalar] | None
