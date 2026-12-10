from pydantic import BaseModel

from app.schemas.settings import PipelineSettings


class ReleaseResponse(BaseModel):
    number: int
    created_at: str
    point_count: int
    # True for the release visitors are served from.
    live: bool
    # What the release answers with: frozen when it was published.
    settings: PipelineSettings
