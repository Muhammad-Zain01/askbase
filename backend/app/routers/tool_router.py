from fastapi import APIRouter


from app.dependencies import ORG_PREFIX, AdminAccess, AdminOrgId
from app.http_providers import ToolsDep
from app.schemas.connectors import (
    ApiInput,
    ApiUpdate,
    AppConnection,
    AppInput,
    ConnectionResult,
    ConnectorView,
    CredentialsInput,
    DraftSwitch,
    KnowledgeTest,
    RemoteInstructions,
    RemoteSwitch,
    TestInput,
    TestResult,
    ToolInstructions,
    ToolOutput,
    VisitorAccess,
    WebTest,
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


@router.post("/tools/knowledge/test", response_model=ToolOutput)
def test_knowledge(access: AdminAccess, body: KnowledgeTest, tools: ToolsDep):
    return tools.test_knowledge(access.org_id, access.user["id"], body.query)


@router.post("/tools/web/test", response_model=ToolOutput)
def test_web(org_id: AdminOrgId, body: WebTest, tools: ToolsDep):
    return tools.test_web(org_id, body.provider, body.capability, body.value)


@router.post("/tools/connectors", status_code=201, response_model=ConnectionResult)
def connect_remote(
    access: AdminAccess, tools: ToolsDep, body: ApiInput
):
    return tools.connect_remote(access.org_id, access.user["id"], body)


@router.post("/tools/apps/{app}", status_code=201, response_model=ConnectionResult)
def connect_app(access: AdminAccess, app: str, body: AppInput, tools: ToolsDep):
    return tools.connect_app(access.org_id, access.user["id"], app, body)


@router.put("/tools/apps/{app}", response_model=ConnectionResult)
def reconnect_app(access: AdminAccess, app: str, body: AppInput, tools: ToolsDep):
    return tools.connect_app(access.org_id, access.user["id"], app, body, replace=True)


@router.post("/tools/apps/{app}/test", response_model=AppConnection)
def check_app(access: AdminAccess, app: str, tools: ToolsDep):
    return tools.check_app(access.org_id, access.user["id"], app)


@router.patch("/tools/connectors/{identifier}/visitors", status_code=204)
def allow_visitors(org_id: AdminOrgId, identifier: str, body: VisitorAccess, tools: ToolsDep):
    tools.allow_visitors(org_id, identifier, body)


@router.put("/tools/connectors/{identifier}", response_model=ConnectorView)
def update_remote(access: AdminAccess, identifier: str, body: ApiUpdate, tools: ToolsDep):
    return tools.update_remote(access.org_id, access.user["id"], identifier, body)


@router.post("/tools/connectors/{identifier}/test", response_model=TestResult)
def test_remote(access: AdminAccess, identifier: str, body: TestInput, tools: ToolsDep):
    return tools.test_remote(access.org_id, access.user["id"], identifier, body)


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
