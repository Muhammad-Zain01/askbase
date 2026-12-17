from pydantic import BaseModel, ConfigDict, Field

from app.schemas.settings import PipelineSettings


class PublishRelease(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str | None = Field(default=None, min_length=1, max_length=80)


class ReleaseResponse(BaseModel):
    name: str | None
    number: int
    created_at: str
    point_count: int
    # True while a channel serves the release or a queued or running evaluation targets it: it cannot be deleted.
    in_use: bool
    # What the release answers with: frozen when it was published.
    settings: PipelineSettings
