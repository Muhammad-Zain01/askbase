from typing import Annotated

from fastapi import APIRouter
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StrictBool,
    field_validator,
)

from app.dependencies import ORG_PREFIX, AdminOrgId, state_dependency
from app.schemas.assistant import normalize_origin
from app.schemas.web import WebLimits
from app.services.tool_service import ToolService
from app.services.website_crawler import normalize_url

router = APIRouter(prefix=ORG_PREFIX, tags=["Tools"])
Tools = Annotated[ToolService, state_dependency("tools")]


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
    web_call_limit: int = Field(3, ge=1, le=4, strict=True)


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


class TestPage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str = Field(min_length=1, max_length=1000)


@router.get("/tools")
def catalog(org_id: AdminOrgId, tools: Tools):
    return tools.catalog(org_id)


@router.patch("/tools", status_code=204)
def update(org_id: AdminOrgId, body: Policy, tools: Tools):
    tools.update(org_id, body.model_dump(exclude_unset=True))


@router.post("/settings/integrations/{name}", status_code=204)
def connect(org_id: AdminOrgId, name: str, body: Connection, tools: Tools):
    tools.configure(org_id, name, body)


@router.delete("/settings/integrations/{name}", status_code=204)
def disconnect(org_id: AdminOrgId, name: str, tools: Tools):
    tools.configure(org_id, name)


@router.post("/settings/integrations/{name}/test", status_code=204)
def test_connection(org_id: AdminOrgId, name: str, body: TestPage, tools: Tools):
    tools.test(org_id, name, body.url)
