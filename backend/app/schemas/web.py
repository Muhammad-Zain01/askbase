"""Server-side ceilings for a single web operation, independent of the turn budget."""

from pydantic import BaseModel, ConfigDict, Field


class WebLimits(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    search_results: int = Field(5, ge=1, le=5)
    news_results: int = Field(5, ge=1, le=5)
    map_links: int = Field(10, ge=1, le=10)
    crawl_pages: int = Field(3, ge=1, le=3)
    crawl_depth: int = Field(1, ge=1, le=2)
    research_sources: int = Field(5, ge=1, le=5)
    firecrawl_credits: int = Field(50, ge=1, le=50)
