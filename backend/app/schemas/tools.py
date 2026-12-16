from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StrictBool,
    field_validator,
    model_validator,
)

from app.schemas.assistant import normalize_origin
from app.schemas.web import WebLimits
from app.models.tools import WEB_FIELDS
from app.services.website_crawler import normalize_url
from app.tools.runtime import MAX_CALLS


class Policy(BaseModel):
    model_config = ConfigDict(extra="forbid")
    workspace_activity: StrictBool = True
    visitor_activity: StrictBool = False
    scraper: str | None = None
    search_web: str | None = None
    search_news: str | None = None
    map_site: str | None = None
    crawl_site: str | None = None
    research_web: str | None = None
    limits: WebLimits = Field(default_factory=WebLimits)
    web_call_limit: int = Field(3, ge=1, le=MAX_CALLS, strict=True)


class Connection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    api_key: SecretStr | None = Field(None, min_length=1, max_length=1024)
    origins: list[str] = Field(default_factory=list, max_length=20)
    restrict_websites: StrictBool = False

    @field_validator("api_key")
    @classmethod
    def validate_key(cls, value):
        if value and any(not "!" <= c <= "~" for c in value.get_secret_value()):
            raise ValueError("Enter a valid API key.")
        return value

    @field_validator("origins")
    @classmethod
    def sites(cls, values):
        result = [normalize_origin(v) for v in values]
        if any(not v.startswith("https://") or "*" in v for v in result):
            raise ValueError("Enter exact HTTPS website origins.")
        origins = list(dict.fromkeys(normalize_url(v).rstrip("/") for v in result))
        if any("," in origin for origin in origins):
            raise ValueError("Enter one HTTPS website per field.")
        return origins


class DocumentKey(BaseModel):
    """A key to test and store. Leave it out to test the saved key and turn the tool on again."""
    model_config = ConfigDict(extra="forbid")
    key: SecretStr | None = Field(None, min_length=1, max_length=10_000)

    @field_validator("key")
    @classmethod
    def clean(cls, value):
        if value is None:
            return None
        text = value.get_secret_value().strip()
        # A Google key is a JSON file. Any other key is one printable word, safe to send in a header.
        if not text or (not text.startswith("{") and any(not "!" <= c <= "~" for c in text)):
            raise ValueError("Enter a valid key.")
        return SecretStr(text)


class DocumentTool(BaseModel):
    id: str
    name: str
    connected: bool
    enabled: bool
    account: str | None


class DocumentToolConnected(BaseModel):
    account: str
    has_documents: bool


class ConnectionCheck(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    capability: str = "scraper"
    url: str | None = Field(None, min_length=1, max_length=1000)
    query: str | None = Field(None, min_length=2, max_length=500)

    @model_validator(mode="after")
    def valid_input(self):
        if self.capability not in WEB_FIELDS:
            raise ValueError("Unknown capability.")
        page = self.capability in ("scraper", "map_site", "crawl_site")
        if page != bool(self.url) or page == bool(self.query):
            raise ValueError("Enter one public URL or search query for this capability.")
        return self
