from typing import Annotated, Literal
from fastapi import APIRouter, Depends, Query, Request

from app.controllers.evaluation_controller import EvaluationController
from app.schemas.evaluation import DatasetCreate, CaseInput, ManualCaseCreate, RunCreate, EvaluationDefaults

router = APIRouter(prefix="/api/evaluations", tags=["Evaluations"])


def get_controller(request: Request):
    return request.app.state.evaluation_controller


Controller = Annotated[EvaluationController, Depends(get_controller)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]
# The Questions table loads more rows as you ask for them, so it may ask for more than a normal list does.
TableLimit = Annotated[int, Query(ge=1, le=500)]


@router.post("/datasets", status_code=202)
def create_dataset(body: DatasetCreate, controller: Controller):
    return controller.create_dataset(body)


@router.get("/datasets")
def datasets(controller: Controller, document_id: str | None = None, limit: Limit = 100, offset: Offset = 0):
    return controller.datasets(document_id, limit, offset)


@router.get("/datasets/{dataset_id}")
def dataset(dataset_id: str, controller: Controller):
    return controller.dataset(dataset_id)


@router.get("/datasets/{dataset_id}/cases")
def cases(dataset_id: str, controller: Controller, limit: Limit = 100, offset: Offset = 0):
    return controller.cases(dataset_id, limit, offset)


@router.get("/cases")
def questions(controller: Controller, document_id: str | None = None, review_status: Literal["pending", "approved", "rejected"] | None = None,
              kind: Literal["answer", "greeting", "unanswerable"] | None = None, q: Annotated[str | None, Query(max_length=200)] = None,
              limit: TableLimit = 100, offset: Offset = 0):
    """Every question across all documents, with its document and the review counts the Questions page shows."""
    return controller.questions(document_id, review_status, kind, q.strip() if q else None, limit, offset)


@router.post("/cases", status_code=201)
def add_question(body: ManualCaseCreate, controller: Controller):
    return controller.add_question(body)


@router.get("/passages")
def passages(document_id: str, controller: Controller):
    """The document text a hand-written question is checked against."""
    return controller.passages(document_id)


@router.post("/datasets/{dataset_id}/cases", status_code=201)
def add_case(dataset_id: str, body: CaseInput, controller: Controller):
    return controller.add_case(dataset_id, body)


@router.patch("/cases/{case_id}")
def edit_case(case_id: str, body: CaseInput, controller: Controller):
    return controller.edit(case_id, body)


@router.delete("/cases/{case_id}", status_code=204)
def delete_case(case_id: str, controller: Controller):
    controller.delete_case(case_id)


@router.post("/runs", status_code=202)
def create_run(body: RunCreate, controller: Controller):
    return controller.create_run(body)


@router.get("/runs")
def runs(controller: Controller, document_id: str | None = None, limit: Limit = 100, offset: Offset = 0):
    return controller.runs(document_id, limit, offset)


@router.get("/runs/{run_id}")
def run(run_id: str, controller: Controller):
    return controller.run(run_id)


@router.delete("/runs/{run_id}", status_code=204)
def delete_run(run_id: str, controller: Controller):
    controller.delete_run(run_id)


@router.get("/runs/{run_id}/results")
def results(run_id: str, controller: Controller, limit: Limit = 100, offset: Offset = 0):
    return controller.results(run_id, limit, offset)


@router.get("/jobs")
def jobs(controller: Controller, limit: Limit = 100, offset: Offset = 0):
    return controller.jobs(limit, offset)


@router.get("/jobs/overview")
def job_overview(controller: Controller, history_limit: Limit = 100):
    """All queued and running jobs, plus recent finished jobs."""
    return controller.job_overview(history_limit)


@router.get("/jobs/{job_id}")
def job(job_id: str, controller: Controller):
    return controller.job(job_id)


@router.post("/jobs/{job_id}/retry", status_code=202)
def retry(job_id: str, controller: Controller):
    return controller.retry(job_id)


@router.get("/index")
def index_info(document_id: str, controller: Controller):
    """How a document is actually indexed (chunk size and overlap), as opposed to the saved settings."""
    return controller.index_info(document_id)


@router.get("/settings")
def settings(controller: Controller):
    return controller.settings()


@router.patch("/settings")
def update_settings(body: EvaluationDefaults, controller: Controller):
    return controller.update_settings(body)
