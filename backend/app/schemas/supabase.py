"""Bounded gateway metadata and the visual builder's domain language."""
from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.schemas.connectors import Parameter, Scalar, StrictInput

Identifier = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9_]{0,62}$")]
Revision = Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]
Action = Literal["select", "count", "insert", "update", "rpc"]


class Column(StrictInput):
    name: Identifier
    type: Literal["integer", "number", "boolean", "text", "date", "timestamp", "decimal", "uuid", "enum"]
    format: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,80}$")
    choices: list[Annotated[str, Field(pattern=r"^[^\p{C}]{1,63}$")]] = Field(max_length=32)
    input: bool
    output: bool
    filter: bool
    required: bool
    unique: bool
    nullable: bool
    generated: bool
    default: bool


class Object(StrictInput):
    id: str = Field(pattern=r"^[0-9]{1,12}$")
    name: Identifier
    kind: Literal["table", "view", "function"]
    action: Action
    revision: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,100}$")
    public: bool
    columns: list[Column] = Field(min_length=1, max_length=128)


class Page(StrictInput):
    revision: str = Field(pattern=r"^[a-f0-9]{64}$")
    total: int = Field(ge=0, le=10000)
    objects: list[Object] = Field(max_length=100)


class Unchanged(StrictInput):
    revision: str = Field(pattern=r"^[a-f0-9]{64}$")
    unchanged: Literal[True]


class Mapping(StrictInput):
    name: Identifier
    op: Literal["value", "eq", "gt", "gte", "lt", "lte"]
    parameter: Parameter | None = None
    fixed: Scalar | None = None
    required: bool = True


def browser_grants(gateway: dict | None, definition: dict) -> list[str]:
    """Include only widgets split out of this exact reviewed audience during migration."""
    channels = definition.get("spec", {}).get("channels", [])
    migrated = (gateway or {}).get("widget_grants", {}).get(definition.get("review"), [])
    return [*channels, *migrated]


class Spec(StrictInput):
    label: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 ._()-]{0,47}$")
    guidance: str = Field(default="", max_length=400, pattern=r"^[^\p{C}]*$")
    target: Object
    mappings: list[Mapping] = Field(max_length=24)
    fields: list[Identifier] = Field(max_length=20)
    order: Identifier | None = None
    limit: int = Field(default=5, ge=1, le=20)
    members: bool = False
    channels: list[Annotated[str, Field(pattern="^[a-f0-9-]{32,36}$")]] = Field(default_factory=list, max_length=50)
    public_review: bool = False


class Save(StrictInput):
    revision: Revision
    spec: Spec


class Preview(Save):
    sample: dict[Parameter, Scalar] = Field(default_factory=dict, max_length=12)


class Result(StrictInput):
    status: Literal["completed"]
    more: bool
    rows: list[dict[Identifier, Scalar | None]] = Field(max_length=20)


class Validated(StrictInput):
    status: Literal["valid"]


class Hold(StrictInput):
    revision: Revision
    suspended: bool


class Decision(StrictInput):
    action: Literal["review", "cancel", "confirm", "status", "revise"]
    approval: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9_-]{43}$")
    inputs: dict[Parameter, Scalar] | None = Field(default=None, max_length=12)

    @model_validator(mode="after")
    def revision_only(self):
        if ("inputs" in self.model_fields_set) != (self.action == "revise") or self.action == "revise" and self.inputs is None:
            raise ValueError("Inputs can only be changed in a fresh review.")
        return self
