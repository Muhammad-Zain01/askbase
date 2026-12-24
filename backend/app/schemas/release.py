from datetime import datetime

from pydantic import BaseModel


class Release(BaseModel):
    version: str
    published_at: datetime
    # The release notes as Markdown.
    notes: str
    url: str


class ReleaseStatus(BaseModel):
    """The AskBase version this installation runs, and the newer release it could update to."""

    current: str
    update: Release | None
