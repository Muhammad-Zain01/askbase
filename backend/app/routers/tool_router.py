from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminOrgId
from app.http_providers import ToolsDep
from app.schemas.tools import Connection, ConnectionCheck, DocumentKey, DocumentTool, DocumentToolConnected, Policy

router = APIRouter(prefix=ORG_PREFIX, tags=["Tools"])


@router.get("/tools")
def catalog(org_id: AdminOrgId, tools: ToolsDep):
    return tools.catalog(org_id)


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


@router.get("/document-tools", response_model=list[DocumentTool])
def document_tools(org_id: AdminOrgId, tools: ToolsDep):
    return tools.documents.catalog(org_id)


@router.post("/document-tools/{name}", response_model=DocumentToolConnected)
def connect_documents(org_id: AdminOrgId, name: str, body: DocumentKey, tools: ToolsDep):
    return tools.documents.connect(org_id, name, body.key.get_secret_value() if body.key else None)


@router.post("/document-tools/{name}/disable", status_code=204)
def disable_documents(org_id: AdminOrgId, name: str, tools: ToolsDep):
    tools.documents.disable(org_id, name)


@router.delete("/document-tools/{name}", status_code=204)
def disconnect_documents(org_id: AdminOrgId, name: str, tools: ToolsDep):
    tools.documents.disconnect(org_id, name)
