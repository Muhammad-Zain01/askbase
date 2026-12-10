from typing import Annotated

from fastapi import APIRouter, Query

from app.controllers.jobs_controller import JobsController
from app.dependencies import ORG_PREFIX, OrgId, state_dependency

router = APIRouter(prefix=f"{ORG_PREFIX}/jobs", tags=["Jobs"])
Controller = Annotated[JobsController, state_dependency("jobs_controller")]


@router.get("")
def jobs(org_id: OrgId, controller: Controller, history_limit: Annotated[int, Query(ge=1, le=100)] = 100):
    return controller.overview(org_id, history_limit)


@router.post("/{job_id}/retry", status_code=202)
def retry(org_id: OrgId, job_id: str, controller: Controller):
    return controller.retry(org_id, job_id)
