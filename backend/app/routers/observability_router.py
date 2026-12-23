from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminAccess, AdminOrgId
from app.http_providers import ObservabilityDep
from app.schemas.observability import LangfuseInput, LangfuseKeys, LangfuseProject, LangfuseView

router = APIRouter(prefix=f"{ORG_PREFIX}/observability", tags=["Observability"])


@router.get("")
def connection(org_id: AdminOrgId, observability: ObservabilityDep) -> LangfuseView | None:
    """Null while the organization is not connected."""
    return observability.view(org_id)


@router.put("")
def save(access: AdminAccess, body: LangfuseInput, observability: ObservabilityDep) -> LangfuseView:
    return observability.save(access.org_id, access.user["id"], body)


@router.post("/test")
def test(access: AdminAccess, body: LangfuseKeys, observability: ObservabilityDep) -> LangfuseProject:
    return LangfuseProject(project_name=observability.test(access.org_id, access.user["id"], body))


@router.delete("", status_code=204)
def disconnect(org_id: AdminOrgId, observability: ObservabilityDep):
    observability.delete(org_id)
