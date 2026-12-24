import hashlib
import logging
from contextlib import nullcontext
from time import perf_counter
from uuid import uuid4

from app.core.providers import PROVIDERS, accepts_chat_model
from app.core.errors import ServiceError, failure_kind, is_provider_outage, safe_error_message
from app.models.evaluation import EvaluationCase as Case, EvaluationDataset as Dataset, EvaluationJob as Job, EvaluationRun as Run
from app.repositories.base import utc_now
from app.core.target import Target
from app.schemas.settings import PipelineSettings
from app.schemas.evaluation import CaseInput
from app.services.background_jobs import BackgroundJobs
from app.services.retrieval_metrics import ranked_retrieval
from app.services.usage_service import UsageRecorder

logger = logging.getLogger("uvicorn.error")
NO_PASSAGES = "This document has no indexed passages. Add it again on the Knowledge page."


class EvaluationService(BackgroundJobs):
    """Evaluation lifecycle and progress shared by the API and Celery worker."""
    def __init__(self, repository, documents, agent, adapter, versions, publish, usage: UsageRecorder):
        self.usage = usage
        self.documents, self.agent = documents, agent
        self.adapter, self.versions = adapter, versions
        super().__init__(repository, publish, "evaluation")

    # --- Reading -----------------------------------------------------------------------------------------------

    def datasets(self, org_id, document_id, limit, offset):
        return self.repository.list(Dataset, org_id, {"document_id": document_id} if document_id else {}, limit, offset)

    def dataset(self, org_id, dataset_id):
        return self.repository.get(Dataset, org_id, dataset_id)

    def cases(self, org_id, dataset_id, limit, offset):
        return self.repository.cases(org_id, dataset_id, limit, offset)

    def questions(self, org_id, document_id, review_status, kind, search, limit, offset):
        items, total = self.repository.questions(org_id, document_id, review_status, kind, search, limit, offset)
        counts, documents = self.repository.question_overview(org_id, document_id)
        return {"items": items, "total": total, "counts": counts, "documents": documents}

    def new_question_passages(self, org_id, document_id):
        """The passages a hand-written question for this document is checked against: those of the question set it
        would join, or the document's current chunks when it has none yet."""
        document = self.document(org_id, document_id)
        dataset = self.repository.latest_ready_dataset(org_id, document["id"])
        passages = dataset["source"].get("passages") if dataset else None
        return [{k: p.get(k) for k in ("filename", "page", "chunk", "text", "chunk_size", "chunk_overlap")}
                for p in passages or self._index_passages(org_id, document)]

    def runs(self, org_id, document_id, limit, offset):
        return self.repository.list(Run, org_id, {"document_id": document_id} if document_id else {}, limit, offset)

    def run(self, org_id, run_id):
        return self.repository.get(Run, org_id, run_id)

    def results(self, org_id, run_id, limit, offset):
        return self.repository.results(org_id, run_id, limit, offset)

    def jobs(self, org_id, limit, offset):
        return self.repository.list(Job, org_id, limit=limit, offset=offset)

    def job_overview(self, org_id, history_limit):
        return self.repository.job_overview(org_id, history_limit)

    def job(self, org_id, job_id):
        return self.repository.get(Job, org_id, job_id)

    def settings_values(self, org_id):
        return self.repository.settings(org_id)

    def save_settings(self, org_id, body):
        values = body.model_dump()
        for role in ("generator", "judge"):
            self.adapter.options(org_id, values, role)
        return self.repository.save_settings(org_id, values)

    def index_info(self, org_id, document_id):
        """How a document is really indexed right now. This can differ from the saved chunk settings, which only
        apply to the next ingestion."""
        self.documents.get(org_id, document_id)
        passages = self.agent.retrieval.inspect_draft(org_id, document_id)
        groups = {}
        for passage in passages:
            key = (passage.get("chunk_size"), passage.get("chunk_overlap"))
            groups[key] = groups.get(key, 0) + 1
        return {"document_id": document_id, "chunks": len(passages),
                "chunk_settings": [{"chunk_size": size, "chunk_overlap": overlap, "chunks": count}
                                   for (size, overlap), count in sorted(groups.items(), key=lambda item: -item[1])]}

    # --- Changing ----------------------------------------------------------------------------------------------

    def document(self, org_id, identifier):
        document = self.documents.get(org_id, identifier)
        if document["status"] != "ready":
            raise ServiceError(409, "Select a successfully ingested document.")
        return document

    def create_dataset(self, org_id, body):
        document = self.document(org_id, body.document_id)
        pipeline = self.versions.pipeline(org_id, Target.draft())
        config = {**self.settings_values(org_id), **pipeline.embedding_settings()}
        config.update(body.model_dump(include={"question_count", "generator_provider", "generator_model"},
                                      exclude_none=True))
        if ("generator" not in PROVIDERS[config["generator_provider"]].roles
                or not accepts_chat_model(config["generator_provider"], config["generator_model"])):
            raise ServiceError(422, "Choose a generator model supported by its provider.")
        pipeline.require_supported_embedding()
        self.adapter.options(org_id, config, "generator")
        self.adapter.options(org_id, config, "embedding")
        result = self.repository.create_dataset(org_id, document, body, config)
        self.dispatch(org_id, result["job_id"])
        return result

    @staticmethod
    def validate_case(body, source):
        if body.kind == "answer" and body.review_status == "approved":
            passages = source.get("passages", [])
            if not body.evidence or any(not any(e.text in p["text"] and (e.page is None or e.page == p.get("page")) for p in passages) for e in body.evidence):
                raise ServiceError(422, "Approved answer cases need supporting quotes present in the saved document evidence.")
            for e in body.evidence:
                if e.relevance is not None and not any(e.text in p["text"] and (e.page, e.chunk) == (p.get("page"), p["chunk"])
                                                      for p in passages):
                    raise ServiceError(422, "A relevance label must identify the exact saved passage it grades.")

    def edit_case(self, org_id, dataset_id, body, case_id=None):
        dataset = self.repository.get(Dataset, org_id, dataset_id)
        self.validate_case(body, dataset["source"])
        return self.repository.edit_case(org_id, dataset_id, body.model_dump(), case_id)

    def add_question(self, org_id, body, *, exchange_id=None):
        """Adds a hand-written question to the document's newest question set (starting one if there is none)."""
        document = self.document(org_id, body.document_id)
        dataset = self.repository.latest_ready_dataset(org_id, document["id"])
        case = CaseInput.model_validate(body.model_dump(exclude={"document_id"}))
        source = dataset["source"] if dataset else {**document, "passages": self._index_passages(org_id, document)}
        self.validate_case(case, source)
        return self.repository.edit_case(
            org_id, dataset["id"] if dataset else str(uuid4()), case.model_dump(), exchange_id=exchange_id,
            manual=None if dataset else (source, self.settings_values(org_id)),
        )

    def dataset_of_case(self, org_id, case_id):
        """The dataset a case belongs to (cases are addressed by their own id)."""
        return self.repository.get(Case, org_id, case_id)["dataset_id"]

    def delete_case(self, org_id, case_id):
        self.repository.delete_case(org_id, case_id)

    def create_run(self, org_id, body):
        dataset = self.repository.get(Dataset, org_id, body.dataset_id) if body.dataset_id else None
        # Everything that shapes the scores is frozen into the run, so the report stays explainable later.
        # A version must stay available until the queued run protects it from deletion.
        requested = Target.parse(body.target)
        if requested.kind == "draft":
            self.document(org_id, dataset["document_id"] if dataset else body.document_id)
            self.versions.require_current_draft(org_id)
        with self.versions.settings.publication_lock(org_id) if requested.kind != "draft" else nullcontext():
            target = self.versions.resolve(org_id, requested)
            pipeline = self.versions.pipeline(org_id, target)
            grading = self.settings_values(org_id)
            config = {**grading, "target": str(target),
                      "rag": pipeline.model_dump(), **self.adapter.grading_info(),
                      **self.agent.evaluation_conditions(org_id, target, pipeline)}
            self.adapter.options(org_id, config, "judge")
            if dataset:
                result = self.repository.create_run(org_id, body.dataset_id, body.scope, config)
            else:
                result = self.repository.create_run_for_document(org_id, body.document_id, body.scope, config)
        self.dispatch(org_id, result["job_id"])
        return result

    def retry(self, org_id, job_id):
        with self.versions.settings.publication_lock(org_id):
            job = self.repository.get(Job, org_id, job_id)
            if job["kind"] != "generate" and job["status"] == "failed":
                run = self.repository.get(Run, org_id, job["target_id"])
                target = self.versions.resolve(org_id, Target.parse(run["config"]["target"]))
                self.check_conditions(org_id, run["config"], target)
            self.repository.retry(org_id, job_id)
        self.dispatch(org_id, job_id)
        return self.repository.get(Job, org_id, job_id)

    def delete_run(self, org_id, run_id):
        self.repository.delete_run(org_id, run_id)

    # --- Background work ---------------------------------------------------------------------------------------

    def process(self, job):
        org_id = job["org_id"]
        target = Dataset if job["kind"] == "generate" else Run
        try:
            self.repository.update(target, org_id, job["target_id"], status="running")
            if job["kind"] == "generate":
                with self.usage.scope(org_id, "generation", job_id=job["id"]):
                    self._generate(job)
            else:
                run = self.repository.get(Run, org_id, job["target_id"])
                knowledge = Target.parse(run["config"]["target"])
                # Hold a shared snapshot across cases. Concurrent readers are safe.
                # A version in use cannot be deleted, so only the draft needs one snapshot across the cases.
                with (self.agent.retrieval.snapshot(org_id, knowledge) if knowledge.kind == "draft" else nullcontext(),
                      self.usage.scope(org_id, "evaluation", job_id=job["id"], run_id=run["id"],
                                       version=knowledge.version)):
                    self._evaluate(job, run, knowledge)
            self.repository.update(Job, org_id, job["id"], status="completed", finished_at=utc_now())
        except Exception as exc:
            logger.error("Evaluation job %s failed (%s)", job["id"], failure_kind(exc))
            self.repository.update(target, org_id, job["target_id"], status="failed")
            self.repository.update(Job, org_id, job["id"], status="failed", error=safe_error_message(exc), finished_at=utc_now())

    def _index_passages(self, org_id, document):
        """The document's chunks as indexed right now. Holding the index lock keeps ingestion from changing them mid-read."""
        passages = self.agent.retrieval.passages(org_id, Target.draft(), document["id"])
        if not passages:
            raise ServiceError(422, NO_PASSAGES)
        return passages

    def _snapshot_passages(self, dataset):
        """Saves the document's chunks into the dataset. Only this short step needs the index to stand still: once the
        chunks are saved, the model can take as long as it likes without blocking uploads."""
        org_id = dataset["org_id"]
        with self.agent.retrieval.snapshot(org_id, Target.draft()):
            self.document(org_id, dataset["document_id"])
            passages = dataset["source"].get("passages") or self.agent.retrieval.passages(org_id, Target.draft(), dataset["document_id"])
            if not passages:
                raise ServiceError(422, NO_PASSAGES)
            self.repository.update(Dataset, org_id, dataset["id"], source={**dataset["source"], "passages": passages})
        return passages

    def _generate(self, job):
        org_id = job["org_id"]
        dataset = self.repository.get(Dataset, org_id, job["target_id"])
        # A retry after a post-save interruption must not duplicate generated cases.
        existing = self.repository.cases(org_id, dataset["id"])
        if existing:
            self.repository.update(Dataset, org_id, dataset["id"], status="ready")
            self.repository.update(Job, org_id, job["id"], completed=len(existing))
            return
        passages = self._snapshot_passages(dataset)
        usage = {}
        started = perf_counter()
        cases = self.adapter.generate(org_id, passages, dataset["config"], usage=usage)
        self.repository.update(Dataset, org_id, dataset["id"], source={**dataset["source"], "passages": passages,
            "generation_usage": usage or None, "generation_latency_ms": round((perf_counter() - started) * 1000)})
        cases = [CaseInput.model_validate(c).model_dump() for c in cases]
        self.repository.save_cases(org_id, dataset["id"], cases)
        self.repository.update(Job, org_id, job["id"], completed=len(cases))

    def check_conditions(self, org_id, config, target):
        if not config.get("judge_provider") or not config["rag"].get("provider"):
            raise ServiceError(409, "Missing evaluation provider. Create a new run.")
        pipeline = PipelineSettings.model_validate(config["rag"])
        expected = self.agent.evaluation_conditions(org_id, target, pipeline)
        if any(config.get(key) != value for key, value in expected.items()):
            raise ServiceError(409, "Evaluation conditions changed. Create a new run.")

    def _evaluate(self, job, run, target):
        org_id = job["org_id"]
        config = run["config"]
        self.check_conditions(org_id, config, target)
        if target.kind == "draft":
            self.document(org_id, run["document_id"])
            self.versions.require_current_draft(org_id, PipelineSettings.model_validate(config["rag"]))
        corpus = self.agent.retrieval.passages(org_id, target, run["document_id"] if run["scope"] == "document" else None)
        document_passages = [p for p in corpus if p.get("document_id") == run["document_id"]]
        if not document_passages:
            raise ServiceError(409, NO_PASSAGES)
        manifest = [{"point_id": p["point_id"], "document_id": p.get("document_id"),
                     "index_version": p.get("index_version"), "chunk_size": p.get("chunk_size"),
                     "chunk_overlap": p.get("chunk_overlap"),
                     "hash": hashlib.sha256(p["text"].encode()).hexdigest()} for p in corpus]
        if run["corpus"] and run["corpus"] != manifest:
            raise ServiceError(409, "Index changed since this run started. Create a new run instead of retrying.")
        self.repository.update(Run, org_id, run["id"], corpus=manifest)
        results = self.repository.results(org_id, run["id"])
        done = {r["case_id"] for r in results}
        for case in run["cases"]:
            if self.stop_event.is_set():
                raise ServiceError(503, "Interrupted by shutdown. Retry to resume completed results.")
            if case["id"] in done:
                continue
            data = {"case": case}
            try:
                execution = self.agent.evaluate(org_id, target, case["question"], config["rag"],
                                              run["document_id"] if run["scope"] == "document" else None,
                                              run_id=run["id"])
                data["execution"] = execution
                usage = {}
                started = perf_counter()
                scores = self.adapter.score(org_id, case, execution, config, usage=usage)
                data.update(metrics=scores, judge_usage=usage or None,
                            judge_latency_ms=round((perf_counter() - started) * 1000))
                if case["kind"] == "answer":
                    scores.update(ranked_retrieval(case, document_passages, execution["ranked_passages"],
                                                   run["document_id"], config["rag"]["top_k"]))
                status = "error" if any(m["status"] == "error" for m in scores.values()) else "completed"
            except Exception as exc:
                if is_provider_outage(exc):
                    raise  # a bad key or no credits would fail every question: stop, keep what finished, let the user retry
                status = "error"
                data["error"] = safe_error_message(exc)
                data["error_type"] = failure_kind(exc)
            self.repository.save_result(org_id, run["id"], case["id"], status, data)
            done.add(case["id"])
            self.repository.update(Job, org_id, job["id"], completed=len(done))
        results = self.repository.results(org_id, run["id"])
        aggregates = {}
        for result in results:
            for name, metric in result["data"].get("metrics", {}).items():
                entry = aggregates.setdefault(name, {"values": [], "errors": 0, "not_applicable": 0})
                if metric["status"] == "scored":
                    entry["values"].append(metric["value"])
                elif metric["status"] == "error":
                    entry["errors"] += 1
                else:
                    entry["not_applicable"] += 1
        summary = {name: {"mean": sum(v["values"]) / len(v["values"]) if v["values"] else None,
                          "scored": len(v["values"]), "errors": v["errors"], "not_applicable": v["not_applicable"]} for name, v in aggregates.items()}
        errors = sum(r["status"] == "error" for r in results)
        self.repository.update(Run, org_id, run["id"], status="completed_with_errors" if errors else "completed",
                               summary={"metrics": summary, "total": len(results), "errors": errors})
