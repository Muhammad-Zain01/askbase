from typing import Annotated

from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminOrgId, state_dependency
from app.schemas.tools import Connection, ConnectionCheck, Policy
from app.services.tool_service import ToolService

router = APIRouter(prefix=ORG_PREFIX, tags=["Tools"])
Tools = Annotated[ToolService, state_dependency("tools")]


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
def test_connection(org_id: AdminOrgId, name: str, body: ConnectionCheck, tools: Tools):
    tools.test(org_id, name, body.url or body.query, body.capability)
