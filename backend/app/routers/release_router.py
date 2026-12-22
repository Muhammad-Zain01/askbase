from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, AdminOrgId
from app.http_providers import ReleasesDep
from app.schemas.release import ReleaseStatus

router = APIRouter(prefix=f"{ORG_PREFIX}/release", tags=["Release"])


@router.get("")
def release(org_id: AdminOrgId, releases: ReleasesDep) -> ReleaseStatus:
    """The same for every organization of the installation. The organization only proves the caller administers one."""
    return releases.status()
