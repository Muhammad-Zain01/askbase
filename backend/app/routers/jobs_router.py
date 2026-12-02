from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.controllers.jobs_controller import JobsController

router = APIRouter(prefix="/api/jobs", tags=["Jobs"])


def get_controller(request: Request) -> JobsController:
    return request.app.state.jobs_controller


Controller = Annotated[JobsController, Depends(get_controller)]


@router.get("")
def jobs(controller: Controller, history_limit: Annotated[int, Query(ge=1, le=100)] = 100):
    return controller.overview(history_limit)


@router.post("/{job_id}/retry", status_code=202)
def retry(job_id: str, controller: Controller):
    return controller.retry(job_id)
