from typing import Annotated

from fastapi import APIRouter, Query

from app.core.target import Target
from app.dependencies import ORG_PREFIX, AdminOrgId, MemberAccess, OrgId
from app.http_providers import EvaluationsDep
from app.repositories.evaluation_repository import MAX_QUESTIONS
from app.schemas.evaluation import (
    DraftedGoodAnswer, EvaluationModelChoice, GenerateInput, GenerationStarted, Job, Question, QuestionInput,
    QuestionPage, QuestionStatus, QuestionToAnswer, Result, ResultLine, Run, RunCreate, RunStarted, ToolSetting, ToolSettingChange,
)

router = APIRouter(prefix=f"{ORG_PREFIX}/evaluations", tags=["Evaluations"])

Offset = Annotated[int, Query(ge=0)]


@router.get("/questions")
def questions(org_id: OrgId, evaluations: EvaluationsDep, status: QuestionStatus | None = None,
              q: Annotated[str, Query(max_length=200)] = "", limit: Annotated[int, Query(ge=1, le=MAX_QUESTIONS)] = 100,
              offset: Offset = 0) -> QuestionPage:
    return evaluations.questions(org_id, status, q.strip(), limit, offset)


@router.post("/questions", status_code=201)
def add_question(org_id: OrgId, body: QuestionInput, evaluations: EvaluationsDep) -> Question:
    return evaluations.add_question(org_id, body, "written")


@router.post("/questions/generate", status_code=202)
def generate(org_id: OrgId, body: GenerateInput, evaluations: EvaluationsDep) -> GenerationStarted:
    return evaluations.generate(org_id, body)


@router.post("/draft-answer")
def draft_answer(org_id: OrgId, body: QuestionToAnswer, evaluations: EvaluationsDep) -> DraftedGoodAnswer:
    return evaluations.draft_answer(org_id, body.question)


@router.patch("/questions/{question_id}")
def edit_question(org_id: OrgId, question_id: str, body: QuestionInput, evaluations: EvaluationsDep) -> Question:
    return evaluations.edit_question(org_id, question_id, body)


@router.delete("/questions/{question_id}", status_code=204)
def delete_question(org_id: OrgId, question_id: str, evaluations: EvaluationsDep) -> None:
    evaluations.delete_question(org_id, question_id)


@router.post("/runs", status_code=202)
def create_run(org_id: OrgId, body: RunCreate, evaluations: EvaluationsDep) -> RunStarted:
    return evaluations.create_run(org_id, Target.parse(body.target))


@router.get("/runs")
def runs(org_id: OrgId, evaluations: EvaluationsDep, limit: Annotated[int, Query(ge=1, le=100)] = 100,
         offset: Offset = 0) -> list[Run]:
    return evaluations.runs(org_id, limit, offset)


@router.get("/runs/{run_id}")
def run(org_id: OrgId, run_id: str, evaluations: EvaluationsDep) -> Run:
    return evaluations.run(org_id, run_id)


@router.delete("/runs/{run_id}", status_code=204)
def delete_run(org_id: OrgId, run_id: str, evaluations: EvaluationsDep) -> None:
    evaluations.delete_run(org_id, run_id)


@router.get("/runs/{run_id}/results")
def results(org_id: OrgId, run_id: str, evaluations: EvaluationsDep) -> list[ResultLine]:
    return evaluations.result_lines(org_id, run_id)


@router.get("/runs/{run_id}/results/{question_id}")
def result(org_id: OrgId, run_id: str, question_id: str, evaluations: EvaluationsDep) -> Result:
    return evaluations.result(org_id, run_id, question_id)


@router.get("/jobs/{job_id}")
def job(org_id: OrgId, job_id: str, evaluations: EvaluationsDep) -> Job:
    return evaluations.job(org_id, job_id)


@router.get("/settings")
def settings(org_id: OrgId, evaluations: EvaluationsDep) -> EvaluationModelChoice:
    return evaluations.settings(org_id)


@router.patch("/settings")
def save_settings(org_id: AdminOrgId, body: EvaluationModelChoice, evaluations: EvaluationsDep) -> EvaluationModelChoice:
    return evaluations.save_settings(org_id, body)


@router.get("/tools")
def tools(access: MemberAccess, evaluations: EvaluationsDep, target: str | None = None) -> list[ToolSetting]:
    return evaluations.tool_settings(access.org_id, access.user["id"], Target.parse(target) if target else None)


@router.put("/tools/{key}")
def save_tool(org_id: AdminOrgId, key: str, body: ToolSettingChange, evaluations: EvaluationsDep) -> ToolSetting:
    return evaluations.save_tool_setting(org_id, key, body)
