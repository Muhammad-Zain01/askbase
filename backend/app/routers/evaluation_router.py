from typing import Annotated, Literal
from fastapi import APIRouter, Query

from app.controllers.evaluation_controller import EvaluationController
from app.dependencies import ORG_PREFIX, AdminOrgId, OrgId, state_dependency
from app.schemas.evaluation import DatasetCreate, CaseInput, ManualCaseCreate, RunCreate, EvaluationDefaults

router = APIRouter(prefix=f"{ORG_PREFIX}/evaluations", tags=["Evaluations"])


Controller = Annotated[EvaluationController, state_dependency("evaluation_controller")]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]
# The Questions table loads more rows as you ask for them, so it may ask for more than a normal list does.
TableLimit = Annotated[int, Query(ge=1, le=500)]


@router.post("/datasets", status_code=202)
def create_dataset(org_id: OrgId, body: DatasetCreate, controller: Controller):
    return controller.create_dataset(org_id, body)


@router.get("/datasets")
def datasets(org_id: OrgId, controller: Controller, document_id: str | None = None, limit: Limit = 100, offset: Offset = 0):
    return controller.datasets(org_id, document_id, limit, offset)


@router.get("/datasets/{dataset_id}")
def dataset(org_id: OrgId, dataset_id: str, controller: Controller):
    return controller.dataset(org_id, dataset_id)


@router.get("/datasets/{dataset_id}/cases")
def cases(org_id: OrgId, dataset_id: str, controller: Controller, limit: Limit = 100, offset: Offset = 0):
    return controller.cases(org_id, dataset_id, limit, offset)


@router.get("/cases")
def questions(org_id: OrgId, controller: Controller, document_id: str | None = None, review_status: Literal["pending", "approved", "rejected"] | None = None,
              kind: Literal["answer", "greeting", "unanswerable"] | None = None, q: Annotated[str | None, Query(max_length=200)] = None,
              limit: TableLimit = 100, offset: Offset = 0):
    """Every question across all documents, with its document and the review counts the Questions page shows."""
    return controller.questions(org_id, document_id, review_status, kind, q.strip() if q else None, limit, offset)


@router.post("/cases", status_code=201)
def add_question(org_id: OrgId, body: ManualCaseCreate, controller: Controller):
    return controller.add_question(org_id, body)


@router.get("/passages")
def passages(org_id: OrgId, document_id: str, controller: Controller):
    """The document text a hand-written question is checked against."""
    return controller.passages(org_id, document_id)


@router.post("/datasets/{dataset_id}/cases", status_code=201)
def add_case(org_id: OrgId, dataset_id: str, body: CaseInput, controller: Controller):
    return controller.add_case(org_id, dataset_id, body)


@router.patch("/cases/{case_id}")
def edit_case(org_id: OrgId, case_id: str, body: CaseInput, controller: Controller):
    return controller.edit(org_id, case_id, body)


@router.delete("/cases/{case_id}", status_code=204)
def delete_case(org_id: OrgId, case_id: str, controller: Controller):
    controller.delete_case(org_id, case_id)


@router.post("/runs", status_code=202)
def create_run(org_id: OrgId, body: RunCreate, controller: Controller):
    return controller.create_run(org_id, body)


@router.get("/runs")
def runs(org_id: OrgId, controller: Controller, document_id: str | None = None, limit: Limit = 100, offset: Offset = 0):
    return controller.runs(org_id, document_id, limit, offset)


@router.get("/runs/{run_id}")
def run(org_id: OrgId, run_id: str, controller: Controller):
    return controller.run(org_id, run_id)


@router.delete("/runs/{run_id}", status_code=204)
def delete_run(org_id: OrgId, run_id: str, controller: Controller):
    controller.delete_run(org_id, run_id)


@router.get("/runs/{run_id}/results")
def results(org_id: OrgId, run_id: str, controller: Controller, limit: Limit = 100, offset: Offset = 0):
    return controller.results(org_id, run_id, limit, offset)


@router.get("/jobs")
def jobs(org_id: OrgId, controller: Controller, limit: Limit = 100, offset: Offset = 0):
    return controller.jobs(org_id, limit, offset)


@router.get("/jobs/overview")
def job_overview(org_id: OrgId, controller: Controller, history_limit: Limit = 100):
    """All queued and running jobs, plus recent finished jobs."""
    return controller.job_overview(org_id, history_limit)


@router.get("/jobs/{job_id}")
def job(org_id: OrgId, job_id: str, controller: Controller):
    return controller.job(org_id, job_id)


@router.post("/jobs/{job_id}/retry", status_code=202)
def retry(org_id: OrgId, job_id: str, controller: Controller):
    return controller.retry(org_id, job_id)


@router.get("/index")
def index_info(org_id: OrgId, document_id: str, controller: Controller):
    """How a document is actually indexed (chunk size and overlap), as opposed to the saved settings."""
    return controller.index_info(org_id, document_id)


@router.get("/settings")
def settings(org_id: OrgId, controller: Controller):
    return controller.settings(org_id)


@router.patch("/settings")
def update_settings(org_id: AdminOrgId, body: EvaluationDefaults, controller: Controller):
    return controller.update_settings(org_id, body)
