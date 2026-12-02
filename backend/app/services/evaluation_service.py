import hashlib
import logging
from threading import Event
from time import perf_counter

from kombu.exceptions import OperationalError

from app.core.errors import ServiceError, is_provider_outage, safe_error_message
from app.models.evaluation import EvaluationCase as Case, EvaluationDataset as Dataset, EvaluationJob as Job, EvaluationRun as Run
from app.repositories.document_repository import utc_now
from app.schemas.evaluation import EvaluationDefaults, CaseInput
from app.services.model_service import ANSWER_PROMPT

logger = logging.getLogger("uvicorn.error")


class EvaluationService:
    """Evaluation lifecycle and progress shared by the API and Celery worker."""
    def __init__(self, repository, documents, rag, adapter, settings, runtime, publish):
        self.repository, self.documents, self.rag = repository, documents, rag
        self.adapter, self.settings, self.runtime = adapter, settings, runtime
        self.publish = publish
        defaults = EvaluationDefaults(generator_model=settings.chat_model, judge_model=settings.chat_model)
        repository.settings(defaults.model_dump())
        self.stop_event = Event()

    def dispatch(self, job_id):
        try:
            self.publish(job_id)
        except (OperationalError, OSError):
            logger.warning("Could not publish evaluation job %s", job_id)
            self.repository.fail_queued(job_id, "Could not reach the evaluation queue. Try again when Redis is available.")

    # --- Reading -----------------------------------------------------------------------------------------------

    def datasets(self, document_id, limit, offset):
        return self.repository.list(Dataset, {"document_id": document_id} if document_id else {}, limit, offset)

    def dataset(self, dataset_id):
        return self.repository.get(Dataset, dataset_id)

    def cases(self, dataset_id, limit, offset):
        return self.repository.cases(dataset_id, limit, offset)

    def questions(self, document_id, review_status, kind, search, limit, offset):
        items, total = self.repository.questions(document_id, review_status, kind, search, limit, offset)
        counts, documents = self.repository.question_overview(document_id)
        return {"items": items, "total": total, "counts": counts, "documents": documents}

    def new_question_passages(self, document_id):
        """The passages a hand-written question for this document is checked against: those of the question set it
        would join, or the document's current chunks when it has none yet."""
        document = self.document(document_id)
        dataset = self.repository.latest_ready_dataset(document["id"])
        passages = dataset["source"].get("passages") if dataset else None
        return [{k: p.get(k) for k in ("filename", "page", "chunk", "text", "chunk_size", "chunk_overlap")}
                for p in passages or self._index_passages(document)]

    def runs(self, document_id, limit, offset):
        return self.repository.list(Run, {"document_id": document_id} if document_id else {}, limit, offset)

    def run(self, run_id):
        return self.repository.get(Run, run_id)

    def results(self, run_id, limit, offset):
        return self.repository.results(run_id, limit, offset)

    def jobs(self, limit, offset):
        return self.repository.list(Job, limit=limit, offset=offset)

    def job_overview(self, history_limit):
        return self.repository.job_overview(history_limit)

    def job(self, job_id):
        return self.repository.get(Job, job_id)

    def settings_values(self):
        return self.repository.settings()

    def save_settings(self, body):
        return self.repository.save_settings(body.model_dump())

    def index_info(self, document_id):
        """How a document is really indexed right now. This can differ from the saved chunk settings, which only
        apply to the next ingestion."""
        if not any(d["id"] == document_id for d in self.documents.list_documents()):
            raise ServiceError(404, "Document not found.")
        passages = self.rag.vectors.passages(document_id)
        groups = {}
        for passage in passages:
            key = (passage.get("chunk_size"), passage.get("chunk_overlap"))
            groups[key] = groups.get(key, 0) + 1
        return {"document_id": document_id, "chunks": len(passages),
                "chunk_settings": [{"chunk_size": size, "chunk_overlap": overlap, "chunks": count}
                                   for (size, overlap), count in sorted(groups.items(), key=lambda item: -item[1])],
                # Chunks indexed before settings were recorded: their chunking is unknown until re-ingestion.
                "legacy": any(p.get("chunk_size") is None for p in passages)}

    # --- Changing ----------------------------------------------------------------------------------------------

    def document(self, identifier):
        document = next((d for d in self.documents.list_documents() if d["id"] == identifier), None)
        if document is None:
            raise ServiceError(404, "Document not found.")
        if document["status"] != "ready":
            raise ServiceError(409, "Select a successfully ingested document.")
        return document

    def create_dataset(self, body):
        document = self.document(body.document_id)
        config = self.repository.settings()
        if body.question_count is not None:
            config = {**config, "question_count": body.question_count}
        if body.generator_model:
            config = {**config, "generator_model": body.generator_model}
        self.adapter.options(config)
        result = self.repository.create_dataset(document, body, config)
        self.dispatch(result["job_id"])
        return result

    def edit_case(self, dataset_id, body, case_id=None):
        dataset = self.repository.get(Dataset, dataset_id)
        values = body.model_dump()
        if body.kind == "answer" and body.review_status == "approved":
            passages = dataset["source"].get("passages", [])
            if not body.evidence or any(not any(e.text in p["text"] and (e.page is None or e.page == p.get("page")) for p in passages) for e in body.evidence):
                raise ServiceError(422, "Approved answer cases need supporting quotes present in the saved document evidence.")
        return self.repository.edit_case(dataset_id, values, case_id)

    def add_question(self, body):
        """Adds a hand-written question to the document's newest question set (starting one if there is none)."""
        document = self.document(body.document_id)
        dataset = self.repository.latest_ready_dataset(document["id"])
        dataset_id = dataset["id"] if dataset else self.repository.create_manual_dataset(document, self._index_passages(document), self.repository.settings())
        return self.edit_case(dataset_id, CaseInput.model_validate(body.model_dump(exclude={"document_id"})))

    def dataset_of_case(self, case_id):
        """The dataset a case belongs to (cases are addressed by their own id)."""
        return self.repository.get(Case, case_id)["dataset_id"]

    def delete_case(self, case_id):
        self.repository.delete_case(case_id)

    def create_run(self, body):
        dataset = self.repository.get(Dataset, body.dataset_id) if body.dataset_id else None
        self.document(dataset["document_id"] if dataset else body.document_id)
        # Everything that shapes the scores is frozen into the run, so the report stays explainable later.
        config = {**self.repository.settings(), "rag": self.runtime.get().model_dump(),
                  "embedding_model": self.settings.embedding_model, "collection": self.settings.collection,
                  "top_k": self.settings.top_k, **self.adapter.grading_info(),
                  "prompt_hash": hashlib.sha256(ANSWER_PROMPT.encode()).hexdigest()}
        self.adapter.options(config)
        if dataset:
            result = self.repository.create_run(body.dataset_id, body.scope, config)
        else:
            result = self.repository.create_run_for_document(body.document_id, body.scope, config)
        self.dispatch(result["job_id"])
        return result

    def retry(self, job_id):
        self.repository.retry(job_id)
        self.dispatch(job_id)
        return self.repository.get(Job, job_id)

    def delete_run(self, run_id):
        self.repository.delete_run(run_id)

    # --- Background work ---------------------------------------------------------------------------------------

    def process(self, job):
        target = Dataset if job["kind"] == "generate" else Run
        try:
            self.repository.update(target, job["target_id"], status="running")
            if job["kind"] == "generate":
                self._generate(job)
            else:
                # Ingestion shares this lock and is refused while it is held, so nothing can change the index
                # between the corpus snapshot and the last answer of the run.
                with self.rag.vectors.corpus_lock:
                    self._evaluate(job)
            self.repository.update(Job, job["id"], status="completed", finished_at=utc_now())
        except Exception as exc:
            logger.error("Evaluation job %s failed (%s)", job["id"], type(exc).__name__)
            self.repository.update(target, job["target_id"], status="failed")
            self.repository.update(Job, job["id"], status="failed", error=safe_error_message(exc), finished_at=utc_now())

    def _index_passages(self, document):
        """The document's chunks as indexed right now. Holding the index lock keeps ingestion from changing them mid-read."""
        with self.rag.vectors.corpus_lock:
            passages = self.rag.vectors.passages(document["id"])
        if not passages:
            raise ServiceError(422, "No document-tagged chunks found. Re-upload this document to refresh legacy metadata.")
        return passages

    def _snapshot_passages(self, dataset):
        """Saves the document's chunks into the dataset. Only this short step needs the index to stand still: once the
        chunks are saved, the model can take as long as it likes without blocking uploads."""
        with self.rag.vectors.corpus_lock:
            self.document(dataset["document_id"])
            passages = dataset["source"].get("passages") or self.rag.vectors.passages(dataset["document_id"])
            if not passages:
                raise ServiceError(422, "No document-tagged chunks found. Re-upload this document to refresh legacy metadata.")
            self.repository.update(Dataset, dataset["id"], source={**dataset["source"], "passages": passages})
        return passages

    def _generate(self, job):
        dataset = self.repository.get(Dataset, job["target_id"])
        # A retry after a post-save interruption must not duplicate generated cases.
        existing = self.repository.cases(dataset["id"])
        if existing:
            self.repository.update(Dataset, dataset["id"], status="ready")
            self.repository.update(Job, job["id"], completed=len(existing))
            return
        passages = self._snapshot_passages(dataset)
        usage = {}
        started = perf_counter()
        cases = self.adapter.generate(passages, dataset["config"], usage=usage)
        self.repository.update(Dataset, dataset["id"], source={**dataset["source"], "passages": passages,
            "generation_usage": usage or None, "generation_latency_ms": round((perf_counter() - started) * 1000)})
        cases = [CaseInput.model_validate(c).model_dump() for c in cases]
        self.repository.save_cases(dataset["id"], cases)
        self.repository.update(Job, job["id"], completed=len(cases))

    def _evaluate(self, job):
        run = self.repository.get(Run, job["target_id"])
        self.document(run["document_id"])
        corpus = self.rag.vectors.passages(run["document_id"] if run["scope"] == "document" else None)
        if not any(p.get("document_id") == run["document_id"] for p in corpus):
            raise ServiceError(409, "Document chunks are missing. Re-upload it before evaluation.")
        manifest = [{"point_id": p["point_id"], "document_id": p.get("document_id"),
                     "index_version": p.get("index_version"), "chunk_size": p.get("chunk_size"),
                     "chunk_overlap": p.get("chunk_overlap"),
                     "hash": hashlib.sha256(p["text"].encode()).hexdigest()} for p in corpus]
        if run["corpus"] and run["corpus"] != manifest:
            raise ServiceError(409, "Index changed since this run started. Create a new run instead of retrying.")
        self.repository.update(Run, run["id"], corpus=manifest)
        results = self.repository.results(run["id"])
        done = {r["case_id"] for r in results}
        for case in run["cases"]:
            if self.stop_event.is_set():
                raise ServiceError(503, "Interrupted by shutdown. Retry to resume completed results.")
            if case["id"] in done:
                continue
            data = {"case": case}
            try:
                execution = self.rag.evaluate(case["question"], run["config"]["rag"]["effective_chat_model"],
                                              run["document_id"] if run["scope"] == "document" else None)
                data["execution"] = execution
                usage = {}
                started = perf_counter()
                scores = self.adapter.score(case, execution, run["config"], usage=usage)
                data.update(metrics=scores, judge_usage=usage or None,
                            judge_latency_ms=round((perf_counter() - started) * 1000))
                status = "error" if any(m["status"] == "error" for m in scores.values()) else "completed"
            except Exception as exc:
                if is_provider_outage(exc):
                    raise  # a bad key or no credits would fail every question: stop, keep what finished, let the user retry
                status = "error"
                data["error"] = safe_error_message(exc)
                data["error_type"] = type(exc).__name__
            self.repository.save_result(run["id"], case["id"], status, data)
            done.add(case["id"])
            self.repository.update(Job, job["id"], completed=len(done))
        results = self.repository.results(run["id"])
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
        self.repository.update(Run, run["id"], status="completed_with_errors" if errors else "completed",
                               summary={"metrics": summary, "total": len(results), "errors": errors})
