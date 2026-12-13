from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class WebsiteDiscoveryInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    url: str = Field(min_length=1, max_length=2048)
    page_limit: int = Field(default=25, ge=1, le=100, strict=True)


class WebsiteInput(WebsiteDiscoveryInput):
    extractor: str | None = Field(default=None, min_length=1, max_length=64)
    mode: Literal["single", "crawl", "selected"] = "single"
    discovery_id: str | None = Field(default=None, max_length=100)
    selected_urls: list[Annotated[str, Field(min_length=1, max_length=2048)]] | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def validate_selection(self):
        if self.extractor and self.mode != "single":
            raise ValueError("External extraction requires a single page.")
        if self.mode == "selected":
            if not self.discovery_id or not self.selected_urls:
                raise ValueError("Discover the website and select at least one page.")
        elif self.discovery_id is not None or self.selected_urls is not None:
            raise ValueError("Page selections require selected-page mode.")
        return self


class AddWebsites(BaseModel):
    model_config = ConfigDict(extra="forbid")
    websites: list[WebsiteInput] = Field(min_length=1, max_length=10)
