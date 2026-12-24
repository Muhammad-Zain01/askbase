"""Server-side ceilings for a single web operation, independent of the turn budget."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

from app.models.tools import WEB_FIELDS

# Tool calls one answering turn may make, whatever the tool. A version freezes a web limit within it.
MAX_CALLS = 4

WebCapability = Literal["scraper", "search_web", "search_news", "map_site", "crawl_site", "research_web", "lookup_company"]


class WebLimits(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    search_results: int = Field(5, ge=1, le=5)
    news_results: int = Field(5, ge=1, le=5)
    map_links: int = Field(10, ge=1, le=10)
    crawl_pages: int = Field(3, ge=1, le=3)
    crawl_depth: int = Field(1, ge=1, le=2)
    research_sources: int = Field(5, ge=1, le=5)
    firecrawl_credits: int = Field(50, ge=1, le=50)


Instruction = Annotated[str, Field(min_length=1, max_length=400)]


class FrozenOperation(BaseModel):
    """A remote operation as it was when a version was made: the connector it belongs to and the definition reviewed
    then. A published turn can use the operation only while the live definition still equals this one."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    connector_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    connector_name: str = Field(min_length=1, max_length=200)
    kind: Literal["api", "twenty"]
    name: str = Field(min_length=1, max_length=128)
    instructions: Instruction | None = Field(default=None, exclude_if=lambda v: v is None)
    definition: dict


class VersionTools(BaseModel):
    """What a version's published answers may use. Frozen when the version is made and validated like the Tools page:
    the same web capabilities, a web call limit within the per-turn budget, and reviewed remote operations."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    instructions: dict[str, Instruction] = Field(default_factory=dict, exclude_if=lambda v: not v)
    knowledge: StrictBool = True
    web: list[WebCapability] = Field(default_factory=list, max_length=len(WEB_FIELDS))
    web_call_limit: int = Field(3, ge=1, le=MAX_CALLS)
    operations: list[FrozenOperation] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def selected_instructions(self):
        selected = {"web." + key for key in self.web}
        if self.knowledge:
            selected.add("knowledge")
        if not self.instructions.keys() <= selected:
            raise ValueError("Instructions must belong to a selected tool.")
        return self

    @field_validator("web")
    @classmethod
    def unique_capabilities(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Each web capability can be chosen once.")
        return value

    @field_validator("operations")
    @classmethod
    def unique_operations(cls, value):
        if len({(item.connector_id, item.name) for item in value}) != len(value):
            raise ValueError("Each operation can be chosen once.")
        return value
