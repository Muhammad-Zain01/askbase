import hashlib
import logging
from contextlib import nullcontext

from app.core.errors import ServiceError, failure_kind, is_outage, safe_error_message
from app.core.target import Target
from app.repositories.document_repository import DocumentRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.schemas.evaluation import (
    DraftedGoodAnswer, EvaluationModelChoice, GenerateInput, GenerationStarted, Graded, Job, NewQuestion,
    Origin, Question, QuestionCounts, QuestionInput, QuestionPage, QuestionStatus,
    Result, ResultLine, Run, RunConfig, RunQuestion, RunStarted, TestedAnswer,
)
from app.schemas.settings import PipelineSettings
from app.services.agent_service import AgentService
from app.services.background_jobs import BackgroundJobs
from app.services.evaluation_cause import CauseFinder
from app.services.evaluation_model import EvaluationModel
from app.services.evaluation_prompts import JUDGE, READ_PASSAGES
from app.services.evaluation_writer import EvaluationWriter, share
from app.services.usage_service import UsageRecorder

logger = logging.getLogger("uvicorn.error")

NO_KNOWLEDGE = "The Draft has no knowledge to test. Add a document or website first."
CHANGED = "The {what} changed since this evaluation started. Start a new one."
STOPPED = "Interrupted by shutdown. Retry to continue. Finished work is kept."
NOTHING_WRITTEN = "No new questions could be written from these documents. Choose others, or write one yourself."


class EvaluationService(BackgroundJobs):
    """Test questions, and the runs that ask them and grade the answers. The API and the worker share it."""

    def __init__(self, repository: EvaluationRepository, agent: AgentService, model: EvaluationModel,
                 documents: DocumentRepository, publish, usage: UsageRecorder):
        super().__init__(repository, publish, "evaluation")
        self.agent = agent
        self.retrieval = agent.retrieval
        self.versions = agent.versions
        self.model = model
        self.writer = EvaluationWriter(model, self.retrieval)
        self.causes = CauseFinder(model, self.retrieval)
        self.documents = documents
        self.usage = usage

    # --- Questions ---------------------------------------------------------------------------------------------

    def questions(self, org_id: str, status: QuestionStatus | None, search: str | None, limit: int, offset: int) -> QuestionPage:
        items, total = self.repository.questions(org_id, status, search, limit, offset)
        return QuestionPage(items=[Question(**item) for item in items], total=total, counts=self.question_counts(org_id))

    def question_counts(self, org_id: str) -> QuestionCounts:
        return QuestionCounts(**self.repository.question_counts(org_id))

    def add_question(self, org_id: str, body: NewQuestion | QuestionInput, origin: Origin, *, exchange_id: str | None = None) -> Question:
        return Question(**self.repository.add_question(org_id, {**body.model_dump(), "origin": origin}, exchange_id))

    def edit_question(self, org_id: str, question_id: str, body: QuestionInput) -> Question:
        return Question(**self.repository.edit_question(org_id, question_id, body.model_dump()))

    def delete_question(self, org_id: str, question_id: str) -> None:
        self.repository.delete_question(org_id, question_id)

    # --- Writing questions -------------------------------------------------------------------------------------

    def generate(self, org_id: str, body: GenerateInput) -> GenerationStarted:
        """Queues writing questions, spread evenly over the documents."""
        self.versions.require_current_draft(org_id)
        self.model.require_key(org_id, self.settings(org_id))
        chosen = self._ready_documents(org_id, body.document_ids)
        documents = [{"id": document["id"], "filename": document["filename"], "count": count}
                     for document, count in zip(chosen, share(body.count, len(chosen)), strict=True) if count]
        title = documents[0]["filename"] if len(documents) == 1 else f"{len(documents)} documents"
        job_id = self.repository.create_generation(org_id, title, documents, body.count)
        self.dispatch(org_id, job_id)
        return GenerationStarted(job_id=job_id)

    def _ready_documents(self, org_id: str, document_ids: list[str]) -> list[dict]:
        saved = {document["id"]: document for document in self.documents.list_documents(org_id)}
        chosen = [saved.get(document_id) for document_id in dict.fromkeys(document_ids)]
        if None in chosen:
            raise ServiceError(404, "Document not found.")
        for document in chosen:
            if document["status"] != "ready":
                raise ServiceError(409, f"{document['filename']} is not ready yet.")
        return chosen

    def draft_answer(self, org_id: str, question: str) -> DraftedGoodAnswer:
        """Drafts a good answer from the Draft for a person to check. Saves nothing."""
        model = self.settings(org_id)
        self.model.require_key(org_id, model)
        with self.usage.scope(org_id, "generation"):
            return self.writer.draft_answer(org_id, model, question)

    # --- Reports -----------------------------------------------------------------------------------------------

    def runs(self, org_id: str, limit: int, offset: int) -> list[Run]:
        return [Run(**item) for item in self.repository.runs(org_id, limit, offset)]

    def run(self, org_id: str, run_id: str) -> Run:
        return Run(**self.repository.run(org_id, run_id))

    def delete_run(self, org_id: str, run_id: str) -> None:
        self.repository.delete_run(org_id, run_id)

    def result_lines(self, org_id: str, run_id: str) -> list[ResultLine]:
        return [ResultLine(**item) for item in self.repository.result_lines(org_id, run_id)]

    def results(self, org_id: str, run_id: str, question_ids: list[str]) -> list[Result]:
        return [Result(**item) for item in self.repository.results(org_id, run_id, question_ids)]

    def result(self, org_id: str, run_id: str, question_id: str) -> Result:
        found = self.results(org_id, run_id, [question_id])
        if not found:
            raise ServiceError(404, "Result not found.")
        return found[0]

    # --- Settings and jobs -------------------------------------------------------------------------------------

    def settings(self, org_id: str) -> EvaluationModelChoice:
        return EvaluationModelChoice(**self.repository.settings(org_id))

    def save_settings(self, org_id: str, choice: EvaluationModelChoice) -> EvaluationModelChoice:
        self.model.require_key(org_id, choice)
        self.repository.save_settings(org_id, choice.provider, choice.model)
        return choice

    def job(self, org_id: str, job_id: str) -> Job:
        return Job(**self.repository.job(org_id, job_id))

    def job_overview(self, org_id: str, history_limit: int) -> list[Job]:
        return [Job(**item) for item in self.repository.job_overview(org_id, history_limit)]

    def retry(self, org_id: str, job_id: str) -> Job:
        with self.versions.settings.publication_lock(org_id):
            job = self.repository.job(org_id, job_id)
            if job["status"] == "failed" and job["kind"] == "evaluate":
                self._require_unchanged(org_id, self.repository.saved_run(org_id, job["target_id"]))
            self.repository.retry(org_id, job_id)
        self.dispatch(org_id, job_id)
        return self.job(org_id, job_id)

    # --- Runs --------------------------------------------------------------------------------------------------

    def create_run(self, org_id: str, requested: Target) -> RunStarted:
        """Freezes everything that shapes the report, so it stays explainable later."""
        if requested.kind == "draft":
            self.versions.require_current_draft(org_id)
        judge = self.settings(org_id)
        self.model.require_key(org_id, judge)
        # A version cannot be deleted between choosing it and the queued run that protects it.
        with self.versions.settings.publication_lock(org_id) if requested.kind != "draft" else nullcontext():
            target = self.versions.resolve(org_id, requested)
            pipeline = self.versions.pipeline(org_id, target)
            config = RunConfig(judge=judge, settings=pipeline, conditions=self._conditions(org_id, target, pipeline))
            title = "Draft" if target.kind == "draft" else f"Version {target.version}"
            run_id, job_id = self.repository.create_run(org_id, str(target), title, config.model_dump(mode="json"))
        self.dispatch(org_id, job_id)
        return RunStarted(run_id=run_id, job_id=job_id)

    def _conditions(self, org_id: str, target: Target, pipeline: PipelineSettings) -> dict[str, str | int]:
        """What an update of AskBase can change under a stopped run."""
        return {**self.agent.evaluation_conditions(org_id, target, pipeline),
                "judge_hash": hashlib.sha256((JUDGE + READ_PASSAGES).encode()).hexdigest()}

    def _require_unchanged(self, org_id: str, run: dict) -> None:
        """A continued run must test the same thing as its finished results."""
        config = RunConfig.model_validate(run["config"])
        target = self.versions.resolve(org_id, Target.parse(run["target"]))
        if self._conditions(org_id, target, config.settings) != config.conditions:
            raise ServiceError(409, CHANGED.format(what="way AskBase answers or grades"))
        if run["draft_hash"] and run["draft_hash"] != self.retrieval.draft_hash(org_id):
            raise ServiceError(409, CHANGED.format(what="Draft"))

    def process(self, job: dict) -> None:
        error = None
        try:
            if job["kind"] == "generate":
                self._generate(job)
            else:
                self._evaluate(job, self.repository.saved_run(job["org_id"], job["target_id"]))
        except Exception as exc:
            logger.error("Evaluation job %s failed (%s)", job["id"], failure_kind(exc))
            error = safe_error_message(exc)
        self.repository.finish(job["org_id"], job["id"], error)

    def _generate(self, job: dict) -> None:
        org_id = job["org_id"]
        model = self.settings(org_id)
        with self.usage.scope(org_id, "generation", job_id=job["id"]):
            for document in job["details"]["documents"][job["completed"]:]:
                if self.stop_event.is_set():
                    raise ServiceError(503, STOPPED)
                already_asked = self.repository.asked_about(org_id, document["filename"])
                written = self.writer.write_questions(org_id, model, document["id"], document["count"], already_asked)
                self.repository.save_written(org_id, job["id"], [item.model_dump() for item in written])
        if not self.repository.job(org_id, job["id"])["details"]["written"]:
            raise ServiceError(409, NOTHING_WRITTEN)

    def _evaluate(self, job: dict, run: dict) -> None:
        org_id, target = job["org_id"], Target.parse(run["target"])
        config = RunConfig.model_validate(run["config"])
        # The Draft stands still during the whole run. A version in use cannot be deleted, so it needs no lock.
        still = self.retrieval.snapshot(org_id, target, pipeline=config.settings) if target.kind == "draft" else nullcontext()
        with still, self.usage.scope(org_id, "evaluation", job_id=job["id"], run_id=run["id"], version=target.version):
            self._require_unchanged(org_id, run)
            if target.kind == "draft" and run["draft_hash"] is None:
                self._remember_draft(org_id, run["id"])
            finished = {line["question_id"] for line in self.repository.result_lines(org_id, run["id"])}
            for question in map(RunQuestion.model_validate, run["questions"]):
                if question.id in finished:
                    continue
                if self.stop_event.is_set():
                    raise ServiceError(503, STOPPED)
                graded = self._test(org_id, run["id"], target, config, question)
                details = {"tested", "cause_passages"}
                self.repository.save_result(org_id, job["id"], run["id"], question.id, {
                    **graded.model_dump(exclude=details), "data": graded.model_dump(mode="json", include=details)})

    def _remember_draft(self, org_id: str, run_id: str) -> None:
        draft_hash = self.retrieval.draft_hash(org_id)
        if draft_hash is None:
            raise ServiceError(409, NO_KNOWLEDGE)
        self.repository.set_draft_hash(org_id, run_id, draft_hash)

    def _test(self, org_id: str, run_id: str, target: Target, config: RunConfig, question: RunQuestion) -> Graded:
        """Asks one question and grades the answer. An outage stops the run; anything else is about this question only."""
        tested: TestedAnswer | None = None
        try:
            tested = self.agent.evaluate(org_id, target, question.question, config.settings, run_id=run_id)
            judgement = self.model.judge(org_id, config.judge, question, tested.answer)
        except Exception as exc:
            if is_outage(exc):
                raise
            return Graded(verdict="not_graded", reason=safe_error_message(exc), tested=tested)
        graded = Graded(verdict=judgement.verdict, reason=judgement.reason, tested=tested)
        if graded.verdict == "failed" and question.expects == "answer":
            self._add_cause(org_id, target, config, question, graded)
        return graded

    def _add_cause(self, org_id: str, target: Target, config: RunConfig, question: RunQuestion, graded: Graded) -> None:
        """A failed answer stays failed when no cause can be found."""
        try:
            likely = self.causes.find(org_id, target, config, question, graded.tested)
        except Exception as exc:
            logger.warning("No likely cause for a failed answer (%s)", failure_kind(exc))
            return
        graded.cause, graded.cause_passages = likely.cause, likely.passages
