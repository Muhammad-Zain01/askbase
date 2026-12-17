from typing import Literal

from fastapi import APIRouter, Response

from app.dependencies import ORG_PREFIX, AdminOrgId, OrgId
from app.http_providers import DashboardDep
from app.schemas.dashboard import Dashboard, UsageSummary

router = APIRouter(prefix=f"{ORG_PREFIX}/dashboard", tags=["Dashboard"])


@router.get("")
def dashboard(org_id: OrgId, service: DashboardDep, days: Literal["7", "30"] = "7") -> Dashboard:
    return service.summary(org_id, 7 if days == "7" else 30)


@router.get("/usage")
def usage(org_id: AdminOrgId, service: DashboardDep, response: Response,
          days: Literal["7", "30"] = "7") -> UsageSummary:
    response.headers["Cache-Control"] = "no-store"
    return service.spend(org_id, 7 if days == "7" else 30)
