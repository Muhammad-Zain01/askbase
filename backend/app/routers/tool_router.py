from typing import Annotated

from fastapi import APIRouter, Body, Query


from app.dependencies import ORG_PREFIX, AdminAccess, AdminOrgId
from app.http_providers import ToolsDep
from app.schemas.connectors import (
    ApiInput,
    ConnectionResult,
    CredentialsInput,
    DraftSwitch,
    McpInput,
    RemoteInstructions,
    RemoteSwitch,
    ToolInstructions,
    Hold,
)
from app.schemas.tools import Connection, ConnectionCheck, Policy

router = APIRouter(prefix=ORG_PREFIX, tags=["Tools"])


@router.get("/tools")
def catalog(access: AdminAccess, tools: ToolsDep):
    return tools.catalog(access.org_id, access.user["id"])


@router.put("/tools/instructions", status_code=204)
def instruct(access: AdminAccess, body: ToolInstructions, tools: ToolsDep):
    tools.instruct(access.org_id, access.user["id"], body)


@router.put("/tools/connectors/{identifier}/instructions", status_code=204)
def instruct_remote(org_id: AdminOrgId, identifier: str, body: RemoteInstructions, tools: ToolsDep):
    tools.instruct_remote(org_id, identifier, body)


@router.patch("/tools/switch", status_code=204)
def switch(access: AdminAccess, body: DraftSwitch, tools: ToolsDep):
    tools.switch(access.org_id, access.user["id"], body)


@router.post("/tools/connectors/test")
def probe(access: AdminAccess, body: McpInput, tools: ToolsDep):
    return tools.probe_mcp(access.org_id, access.user["id"], body)


@router.post("/tools/connectors", status_code=201, response_model=ConnectionResult)
def connect_remote(
    access: AdminAccess, tools: ToolsDep, body: Annotated[McpInput | ApiInput, Body(discriminator="kind")]
):
    return tools.connect_remote(access.org_id, access.user["id"], body)


@router.post("/tools/connectors/{identifier}/refresh", status_code=204)
def refresh_remote(access: AdminAccess, identifier: str, tools: ToolsDep):
    tools.refresh_remote(access.org_id, access.user["id"], identifier)


@router.put("/tools/connectors/{identifier}/credentials", status_code=204)
def replace_credentials(access: AdminAccess, identifier: str, body: CredentialsInput, tools: ToolsDep):
    tools.replace_credentials(access.org_id, access.user["id"], identifier, body)


@router.patch("/tools/connectors/{identifier}", status_code=204)
def switch_remote(access: AdminAccess, identifier: str, body: RemoteSwitch, tools: ToolsDep):
    tools.switch_remote(access.org_id, identifier, body)


@router.delete("/tools/connectors/{identifier}", status_code=204)
def remove_remote(org_id: AdminOrgId, identifier: str, tools: ToolsDep):
    tools.remove_remote(org_id, identifier)


@router.patch("/tools", status_code=204)
def update(org_id: AdminOrgId, body: Policy, tools: ToolsDep):
    tools.update(org_id, body.model_dump(exclude_unset=True))


@router.post("/settings/integrations/{name}", status_code=204)
def connect(org_id: AdminOrgId, name: str, body: Connection, tools: ToolsDep):
    tools.configure(org_id, name, body)


@router.delete("/settings/integrations/{name}", status_code=204)
def disconnect(org_id: AdminOrgId, name: str, tools: ToolsDep):
    tools.configure(org_id, name)


@router.post("/settings/integrations/{name}/test", status_code=204)
def test_connection(org_id: AdminOrgId, name: str, body: ConnectionCheck, tools: ToolsDep):
    tools.test(org_id, name, body.url or body.query, body.capability)
@router.put("/tools/connectors/{identifier}/access", status_code=204)
def hold_connection(org_id: AdminOrgId, identifier: str, body: Hold, tools: ToolsDep):
    tools.connectors.restrict(org_id, identifier, body.revision, body.suspended)
