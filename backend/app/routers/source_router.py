from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.controllers.source_controller import SourceController
from app.schemas.source import AddWebsites, WebsiteDiscoveryInput

router = APIRouter(prefix="/api/sources/websites", tags=["Website sources"])


def get_controller(request: Request) -> SourceController:
    return request.app.state.source_controller


Controller = Annotated[SourceController, Depends(get_controller)]


@router.get("")
def websites(controller: Controller):
    return controller.list()


@router.post("", status_code=202)
def add_websites(body: AddWebsites, controller: Controller):
    return controller.add(body)


@router.post("/discoveries", status_code=202)
def start_discovery(body: WebsiteDiscoveryInput, controller: Controller):
    return controller.start_discovery(body)


@router.get("/discoveries/{discovery_id}")
def discovery(discovery_id: str, controller: Controller):
    return controller.discovery(discovery_id)


@router.get("/{source_id}")
def website(source_id: str, controller: Controller):
    return controller.detail(source_id)

@router.get("/{source_id}/pages/{page_id}/content")
def page_content(source_id: str, page_id: str, controller: Controller) -> dict[str, str | None]:
    return controller.page_content(source_id, page_id)


@router.post("/{source_id}/retry", status_code=204)
def retry_website(source_id: str, controller: Controller):
    controller.retry(source_id)


@router.delete("/{source_id}", status_code=204)
def delete_website(source_id: str, controller: Controller):
    controller.delete(source_id)


@router.delete("/{source_id}/pages/{page_id}", status_code=204)
def delete_website_page(source_id: str, page_id: str, controller: Controller):
    controller.delete(source_id, page_id)
