from typing import Annotated

from fastapi import APIRouter, Body, Query

from app.core.errors import ServiceError
from app.schemas.supabase import Hold, Preview, Revision, Save, browser_grants

from app.dependencies import ORG_PREFIX, AdminAccess, AdminOrgId
from app.http_providers import ToolsDep
from app.schemas.connectors import (
    ApiInput,
    ConnectionResult,
    CredentialsInput,
    DraftSwitch,
    McpInput,
    RemoteSwitch,
    SupabaseInput,
)
from app.schemas.tools import Connection, ConnectionCheck, Policy

router = APIRouter(prefix=ORG_PREFIX, tags=["Tools"])


@router.get("/tools")
def catalog(access: AdminAccess, tools: ToolsDep):
    return tools.catalog(access.org_id, access.user["id"])


@router.patch("/tools/switch", status_code=204)
def switch(access: AdminAccess, body: DraftSwitch, tools: ToolsDep):
    tools.switch(access.org_id, access.user["id"], body)


@router.post("/tools/connectors/test")
def probe(access: AdminAccess, body: SupabaseInput, tools: ToolsDep):
    return tools.supabase.probe(access.org_id, access.user["id"], body)


@router.post("/tools/connectors", status_code=201, response_model=ConnectionResult)
def connect_remote(
    access: AdminAccess, tools: ToolsDep, body: Annotated[McpInput | ApiInput | SupabaseInput, Body(discriminator="kind")]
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
    tools.switch_remote(access.org_id, identifier, body, user=access.user["id"])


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


@router.get("/tools/connectors/{identifier}/objects")
def objects(access: AdminAccess, identifier: str, tools: ToolsDep, offset: int = Query(0, ge=0, le=10000),
            revision: str = Query("", max_length=64), search: str = Query("", max_length=63), force: bool = False):
    return tools.supabase.discover(access.org_id, access.user["id"], identifier, offset=offset,
                                    revision=revision, search=search, force=force)


@router.post("/tools/connectors/{identifier}/operations/preview")
def preview(access: AdminAccess, identifier: str, body: Preview, tools: ToolsDep):
    return tools.supabase.configure(access.org_id, access.user["id"], identifier, body, preview=True)


@router.post("/tools/connectors/{identifier}/operations", status_code=201)
def create_tool(access: AdminAccess, identifier: str, body: Save, tools: ToolsDep):
    return tools.supabase.configure(access.org_id, access.user["id"], identifier, body)


@router.put("/tools/connectors/{identifier}/operations/{name}")
def replace_tool(access: AdminAccess, identifier: str, name: str, body: Save, tools: ToolsDep):
    return tools.supabase.configure(access.org_id, access.user["id"], identifier, body, name)


@router.get("/tools/connectors/{identifier}/operations/{name}")
def inspect_tool(org_id: AdminOrgId, identifier: str, name: str, tools: ToolsDep):
    item = tools.supabase.item(org_id, identifier)
    if name not in item.definitions:
        raise ServiceError(404, "Tool not found.")
    definition = item.definitions[name]
    return dict(definition["spec"], channels=browser_grants(item.gateway, definition))


@router.delete("/tools/connectors/{identifier}/operations/{name}")
def delete_tool(org_id: AdminOrgId, identifier: str, name: str, revision: Revision, tools: ToolsDep):
    return tools.connectors.operation(org_id, tools.supabase.item(org_id, identifier, revision), name, None)


@router.put("/tools/connectors/{identifier}/access", status_code=204)
def hold_connection(org_id: AdminOrgId, identifier: str, body: Hold, tools: ToolsDep):
    tools.connectors.restrict(org_id, identifier, body.revision, body.suspended)


@router.put("/tools/connectors/{identifier}/operations/{name}/access", status_code=204)
def hold_tool(org_id: AdminOrgId, identifier: str, name: str, body: Hold, tools: ToolsDep):
    tools.connectors.restrict(org_id, identifier, body.revision, body.suspended, name)
