from typing import Literal

from fastapi import APIRouter

from app.dependencies import ORG_PREFIX, OrgId
from app.http_providers import DashboardDep
from app.schemas.dashboard import Dashboard

router = APIRouter(prefix=f"{ORG_PREFIX}/dashboard", tags=["Dashboard"])


@router.get("")
def dashboard(org_id: OrgId, service: DashboardDep, days: Literal["7", "30"] = "7") -> Dashboard:
    return service.summary(org_id, 7 if days == "7" else 30)
