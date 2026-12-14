from typing import Annotated

from fastapi import APIRouter, Query

from app.dependencies import ORG_PREFIX, OrgId
from app.http_providers import JobsControllerDep

router = APIRouter(prefix=f"{ORG_PREFIX}/jobs", tags=["Jobs"])


@router.get("")
def jobs(org_id: OrgId, controller: JobsControllerDep, history_limit: Annotated[int, Query(ge=1, le=100)] = 100):
    return controller.overview(org_id, history_limit)


@router.post("/{job_id}/retry", status_code=202)
def retry(org_id: OrgId, job_id: str, controller: JobsControllerDep):
    return controller.retry(org_id, job_id)
