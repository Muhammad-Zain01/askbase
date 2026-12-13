from typing import Annotated

from fastapi import APIRouter

from app.controllers.source_controller import SourceController
from app.dependencies import ORG_PREFIX, OrgId, state_dependency
from app.schemas.source import AddWebsites, WebsiteDiscoveryInput

router = APIRouter(prefix=f"{ORG_PREFIX}/sources/websites", tags=["Website sources"])
Controller = Annotated[SourceController, state_dependency("source_controller")]


@router.get("/extractor")
def extractor(org_id: OrgId, controller: Controller):
    tools = controller.service.tools
    key = tools.repository.policy(org_id)["scraper"]
    return {"id": key, "name": tools.provider(key).name} if key else None


@router.get("")
def websites(org_id: OrgId, controller: Controller):
    return controller.list(org_id)


@router.post("", status_code=202)
def add_websites(org_id: OrgId, body: AddWebsites, controller: Controller):
    return controller.add(org_id, body)


@router.post("/discoveries", status_code=202)
def start_discovery(org_id: OrgId, body: WebsiteDiscoveryInput, controller: Controller):
    return controller.start_discovery(org_id, body)


@router.get("/discoveries/{discovery_id}")
def discovery(org_id: OrgId, discovery_id: str, controller: Controller):
    return controller.discovery(org_id, discovery_id)


@router.get("/{source_id}")
def website(org_id: OrgId, source_id: str, controller: Controller):
    return controller.detail(org_id, source_id)


@router.get("/{source_id}/pages/{page_id}/content")
def page_content(org_id: OrgId, source_id: str, page_id: str, controller: Controller) -> dict[str, str | None]:
    return controller.page_content(org_id, source_id, page_id)


@router.post("/{source_id}/retry", status_code=204)
def retry_website(org_id: OrgId, source_id: str, controller: Controller):
    controller.retry(org_id, source_id)


@router.delete("/{source_id}", status_code=204)
def delete_website(org_id: OrgId, source_id: str, controller: Controller):
    controller.delete(org_id, source_id)


@router.delete("/{source_id}/pages/{page_id}", status_code=204)
def delete_website_page(org_id: OrgId, source_id: str, page_id: str, controller: Controller):
    controller.delete(org_id, source_id, page_id)
