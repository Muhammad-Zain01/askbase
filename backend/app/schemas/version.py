from typing import Self

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator

from app.schemas.settings import PipelineSettings
from app.schemas.web import MAX_CALLS, VersionTools, WebCapability

NAME_MAX = 80
NOTE_MAX = 500


def _clean(value: str | None) -> str | None:
    return value.strip() or None if value is not None else None


class SaveOverrides(BaseModel):
    """What Save as new version may change. The embedding provider, model and chunking belong to the snapshot, so they
    are accepted only to be refused with a message to Publish."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    instructions: str | None = Field(default=None, max_length=2000)
    chat_model: str | None = Field(default=None, min_length=1, max_length=200)
    top_k: int | None = Field(default=None, ge=1, le=20, strict=True)
    provider: str | None = None
    embedding_model: str | None = None
    chunk_size: int | None = None
    chunk_overlap: int | None = None


class OperationChoice(BaseModel):
    review: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    model_config = ConfigDict(extra="forbid")
    connector_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    name: str = Field(min_length=1, max_length=128)


class ToolChoice(BaseModel):
    """What the version's published answers may use. Everything is frozen when the version is made: web capabilities
    need an active verified provider and operations must be reviewed and on in Tools. Leaving it out keeps the
    knowledge only, or a source version's tools."""

    model_config = ConfigDict(extra="forbid")
    knowledge: bool = Field(default=True, strict=True)
    web: list[WebCapability] = Field(default_factory=list, max_length=6)
    # Web calls per turn. Left out, a version takes the source's limit or the one set in Tools.
    web_call_limit: StrictInt | None = Field(None, ge=1, le=MAX_CALLS)
    operations: list[OperationChoice] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def once_each(self) -> Self:
        if len(set(self.web)) != len(self.web) or len({(i.connector_id, i.name) for i in self.operations}) != len(self.operations):
            raise ValueError("Choose each tool once.")
        return self


class CreateVersion(BaseModel):
    """Publish the Draft, or with `from_version` save that version again under a new name with other answer settings."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=NAME_MAX)
    note: str | None = Field(default=None, max_length=NOTE_MAX)
    from_version: int | None = Field(default=None, ge=1)
    settings: SaveOverrides | None = None
    tools: ToolChoice | None = None

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode="after")
    def settings_need_a_source(self) -> Self:
        if self.settings is not None and self.from_version is None:
            raise ValueError("Publishing the Draft uses the Draft's settings. Change them before publishing.")
        return self


class VersionUpdate(BaseModel):
    """The only change a saved version accepts. Leaving a field out keeps it; `note: null` clears the note."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str | None = Field(default=None, min_length=1, max_length=NAME_MAX)
    note: str | None = Field(default=None, max_length=NOTE_MAX)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode="after")
    def something_changes(self) -> Self:
        fields = self.model_fields_set
        if not fields or ("name" in fields and self.name is None):
            raise ValueError("Send a name, a note or both.")
        return self

    def changes(self) -> dict:
        return {key: getattr(self, key) for key in ("name", "note") if key in self.model_fields_set}


class VersionOperation(BaseModel):
    review: str | None = Field(None, exclude_if=lambda v: v is None)
    label: str | None = Field(None, exclude_if=lambda v: v is None)
    effect: str | None = Field(None, exclude_if=lambda v: v is None)
    connector_id: str
    connector_name: str
    kind: str
    name: str
    # The HTTP method of a Custom API operation. An MCP tool has none.
    method: str | None


class VersionToolsView(BaseModel):
    """What a version's published answers use. The reviewed definitions stay on the server."""

    knowledge: bool
    web: list[str]
    web_call_limit: int
    operations: list[VersionOperation]

    @classmethod
    def of(cls, tools: dict) -> "VersionToolsView":
        frozen = VersionTools.model_validate(tools)
        return cls(knowledge=frozen.knowledge, web=list(frozen.web), web_call_limit=frozen.web_call_limit,
                   operations=[VersionOperation(**item.model_dump(exclude={"definition"}),
                                                review=item.definition.get("review") if item.kind == "supabase" else None,
                                                label=item.definition["spec"]["label"] if item.kind == "supabase" else None,
                                                effect=item.definition.get("effect") if item.kind == "supabase" else None,
                                                method=(item.definition["spec"]["target"]["action"].upper()
                                                        if item.kind == "supabase" else item.definition.get("request", {}).get("method")))
                               for item in frozen.operations])


class VersionResponse(BaseModel):
    name: str
    note: str | None
    number: int
    # The version whose Publish made the knowledge this version reads. Versions saved from it share it.
    snapshot: int
    created_at: str
    point_count: int
    # True while a channel serves the version or a queued or running evaluation targets it: it cannot be deleted.
    in_use: bool
    # What the version answers with: frozen when it was made.
    settings: PipelineSettings
    tools: VersionToolsView
