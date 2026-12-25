import hashlib
import json
from uuid import uuid4

from sqlalchemy import and_, case, delete, func, or_, select

from app.models.visitor import VisitorExchange
from app.core.errors import ServiceError
from app.models.evaluation import EvaluationDataset as Dataset, EvaluationCase as Case, EvaluationRun as Run, EvaluationResult as Result, EvaluationJob as Job, EvaluationSettings
from app.repositories.base import OrgRepository, utc_now
from app.repositories.base import row as base_row

MAX_CASES_PER_DATASET = 100
REVIEW_STATUSES = ('pending', 'approved', 'rejected')
ACTIVE_JOB_STATUSES = ('queued', 'running')


# Columns used only for ordering. They stay out of API responses and of the saved run snapshots, so clients that send a
# case back to edit it, and reports written before the column existed, keep exactly the same shape.
INTERNAL_COLUMNS = {"position"}


def row(value):
    return base_row(value, exclude=INTERNAL_COLUMNS)


def questions_fingerprint(cases):
    """A short hash of what a run asks: the questions, expected answers and evidence, in order.

    Two runs with the same fingerprint asked exactly the same thing, even if the dataset's revision number moved
    in between (for example because an unapproved question was edited).
    """
    def quote_snapshot(quote):
        fields = [quote["text"], quote.get("page"), quote.get("chunk")]
        if quote.get("relevance") is not None:
            fields.append(quote["relevance"])
        return fields

    payload = [[c["kind"], c["question"], c["reference_answer"], [quote_snapshot(e) for e in c["evidence"]]] for c in cases]
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False).encode()).hexdigest()[:16]


class EvaluationRepository(OrgRepository):
    def get(self, model, org_id, identifier):
        with self.read() as session:
            return row(self.require(session, model, org_id, identifier, "Evaluation resource not found."))

    def list(self, model, org_id, filters=None, limit=100, offset=0):
        query = select(model).where(model.org_id == org_id).filter_by(**(filters or {}))
        query = query.order_by(model.created_at.desc(), model.id) if hasattr(model, "created_at") else query.order_by(model.id)
        with self.read() as session:
            return [row(item) for item in session.scalars(query.limit(limit).offset(offset))]

    def job_overview(self, org_id, history_limit):
        """All active jobs and the latest finished jobs, with their document names from saved snapshots."""
        active = Job.status.in_(ACTIVE_JOB_STATUSES)
        history = select(Job.id).where(Job.org_id == org_id, ~active).order_by(
            Job.finished_at.desc(), Job.created_at.desc(), Job.id).limit(history_limit)
        dataset_id = case((Job.kind == 'generate', Job.target_id), else_=Run.dataset_id)
        order = case((Job.status == 'running', 0), (Job.status == 'queued', 1), else_=2)
        query = (
            select(Job, Dataset.document_id, Dataset.source['filename'].as_string())
            .outerjoin(Run, and_(Job.kind == 'evaluate', Job.target_id == Run.id, Run.org_id == org_id))
            .outerjoin(Dataset, and_(Dataset.id == dataset_id, Dataset.org_id == org_id))
            .where(Job.org_id == org_id, or_(active, Job.id.in_(history)))
            .order_by(order, Job.finished_at.desc(), Job.created_at.desc(), Job.id)
        )
        with self.read() as session:
            return [{**row(job), 'document_id': document_id, 'document_name': name}
                    for job, document_id, name in session.execute(query)]

    def cases(self, org_id, dataset_id, limit=MAX_CASES_PER_DATASET, offset=0):
        """A dataset's questions in the order they were added."""
        with self.read() as session:
            self.require(session, Dataset, org_id, dataset_id, "Evaluation resource not found.")
            query = select(Case).where(Case.org_id == org_id, Case.dataset_id == dataset_id).order_by(Case.position, Case.id)
            return [row(item) for item in session.scalars(query.limit(limit).offset(offset))]

    @staticmethod
    def _filtered(query, org_id, document_id=None, review_status=None, kind=None, search=None):
        query = query.where(Case.org_id == org_id)
        if document_id:
            query = query.where(Dataset.document_id == document_id)
        if review_status:
            query = query.where(Case.review_status == review_status)
        if kind:
            query = query.where(Case.kind == kind)
        if search:
            query = query.where(Case.question.icontains(search, autoescape=True))
        return query

    def questions(self, org_id, document_id=None, review_status=None, kind=None, search=None, limit=50, offset=0):
        """Questions from every dataset, newest set first and in dataset order, each with the document it belongs to."""
        base = select(Case, Dataset.document_id, Dataset.source, Dataset.created_at).join(Dataset, Case.dataset_id == Dataset.id)
        base = self._filtered(base, org_id, document_id, review_status, kind, search)
        with self.read() as session:
            total = session.scalar(select(func.count()).select_from(base.subquery()))
            rows = session.execute(base.order_by(Dataset.created_at.desc(), Case.position, Case.id).limit(limit).offset(offset)).all()
        items = [{**row(case), "document_id": owner, "document_name": source.get("filename"), "dataset_created_at": created}
                 for case, owner, source, created in rows]
        return items, total

    def question_overview(self, org_id, document_id=None):
        """How many questions are in each review state (for the chosen document), and which documents have questions."""
        counts = dict.fromkeys(REVIEW_STATUSES, 0)
        with self.read() as session:
            joined = select(Case.review_status, func.count()).join(Dataset, Case.dataset_id == Dataset.id).where(Case.org_id == org_id)
            if document_id:
                joined = joined.where(Dataset.document_id == document_id)
            counts.update(dict(session.execute(joined.group_by(Case.review_status)).all()))
            per_document = session.execute(
                select(Dataset.document_id, Dataset.source, Dataset.created_at, Case.review_status, func.count())
                .join(Dataset, Case.dataset_id == Dataset.id).where(Case.org_id == org_id)
                .group_by(Dataset.document_id, Dataset.id, Case.review_status)).all()
        documents = {}
        for owner, source, created, status, count in per_document:
            entry = documents.setdefault(owner, {"document_id": owner, "document_name": source.get("filename"), "total": 0, "approved": 0})
            entry["total"] += count
            entry["approved"] += count if status == "approved" else 0
        return counts, sorted(documents.values(), key=lambda d: d["document_name"] or "")

    def latest_ready_dataset(self, org_id, document_id):
        with self.read() as session:
            dataset = session.scalar(select(Dataset).where(
                Dataset.org_id == org_id, Dataset.document_id == document_id, Dataset.status == "ready")
                .order_by(Dataset.created_at.desc()).limit(1))
            return row(dataset) if dataset else None

    def results(self, org_id, run_id, limit=None, offset=0):
        """A run's results in the order its questions were asked (not by random id)."""
        with self.read() as session:
            run = self.require(session, Run, org_id, run_id, "Evaluation resource not found.")
            order = {case["id"]: index for index, case in enumerate(run.cases)}
            scope = (Result.org_id == org_id, Result.run_id == run_id)
            if limit is not None:
                # Sort IDs first so a page does not deserialize every saved answer and its contexts.
                ids = sorted(session.scalars(select(Result.case_id).where(*scope)), key=order.__getitem__)
                scope += (Result.case_id.in_(ids[offset:offset + limit]),)
            found = [row(item) for item in session.scalars(select(Result).where(*scope))]
        return sorted(found, key=lambda item: order[item["case_id"]])

    def settings(self, org_id):
        with self.read() as session:
            item = session.get(EvaluationSettings, org_id)
            if item is None:
                raise ServiceError(409, "The evaluation configuration is unavailable.")
            return item.values

    def save_settings(self, org_id, values):
        with self.write(org_id) as session:
            session.merge(EvaluationSettings(org_id=org_id, values=values))
        return values

    @staticmethod
    def job(org_id, kind, target_id, total):
        return Job(id=str(uuid4()), org_id=org_id, kind=kind, target_id=target_id, status="queued", completed=0,
                   total=total, attempts=0, created_at=utc_now())

    def create_dataset(self, org_id, document, body, config):
        dataset = Dataset(id=str(uuid4()), org_id=org_id, document_id=document["id"], name=body.name,
                          revision=1, status="queued", source=document, config=config, created_at=utc_now())
        job = self.job(org_id, "generate", dataset.id, config["question_count"])
        with self.write(org_id) as session:
            session.add_all([dataset, job])
            session.flush()
            return {"dataset_id": dataset.id, "job_id": job.id}

    @staticmethod
    def next_position(session, org_id, dataset_id):
        return (session.scalar(select(func.max(Case.position)).where(Case.org_id == org_id, Case.dataset_id == dataset_id)) or 0) + 1

    def save_cases(self, org_id, dataset_id, cases):
        with self.write(org_id) as session:
            dataset = self.require(session, Dataset, org_id, dataset_id, "Evaluation resource not found.")
            position = self.next_position(session, org_id, dataset_id)
            for offset, case in enumerate(cases):
                session.add(Case(id=str(uuid4()), org_id=org_id, dataset_id=dataset_id, position=position + offset, **case))
            dataset.status = "ready"

    def edit_case(self, org_id, dataset_id, values, case_id=None, *, exchange_id=None, manual=None):
        with self.write(org_id) as session:
            if manual is None:
                dataset = self.require(session, Dataset, org_id, dataset_id, "Evaluation resource not found.")
            else:
                source, config = manual
                # Include the first dataset in the same transaction as its question and exchange link.
                dataset = Dataset(id=dataset_id, org_id=org_id, document_id=source["id"], name="Manual questions",
                                  revision=1, status="ready", source=source, config=config, created_at=utc_now())
                session.add(dataset)
                session.flush()
            if dataset.status != "ready":
                raise ServiceError(409, "Wait for dataset generation to finish.")
            if case_id:
                item = self.require(session, Case, org_id, case_id, "Evaluation resource not found.")
                if item.dataset_id != dataset_id:
                    raise ServiceError(404, "Case does not belong to this dataset.")
                # Saving what is already saved is not an edit, so it must not start a new revision.
                if all(getattr(item, key) == value for key, value in values.items()):
                    return row(item)
                for key, value in values.items():
                    setattr(item, key, value)
            else:
                if session.scalar(select(Case.id).where(Case.org_id == org_id, Case.dataset_id == dataset_id)
                                  .offset(MAX_CASES_PER_DATASET - 1).limit(1)):
                    raise ServiceError(409, f"A dataset supports at most {MAX_CASES_PER_DATASET} cases.")
                item = Case(id=str(uuid4()), org_id=org_id, dataset_id=dataset_id,
                            position=self.next_position(session, org_id, dataset_id), **values)
                session.add(item)
                if exchange_id is not None:
                    exchange = self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.")
                    if exchange.status == "pending" or exchange.promoted_case_id:
                        raise ServiceError(409, "This question is pending or already promoted.")
                    session.flush()
                    exchange.promoted_case_id = item.id
            dataset.revision += 1
            session.flush()
            return row(item)

    def delete_case(self, org_id, case_id):
        with self.write(org_id) as session:
            case = self.require(session, Case, org_id, case_id, "Evaluation resource not found.")
            dataset = self.require(session, Dataset, org_id, case.dataset_id, "Evaluation resource not found.")
            if dataset.status != "ready":
                raise ServiceError(409, "Only questions in a ready dataset can be deleted.")
            session.delete(case)
            dataset.revision += 1

    @staticmethod
    def _queue_run(session, org_id, datasets, cases, scope, config):
        if not cases:
            raise ServiceError(422, "Approve at least one question before running an evaluation.")
        dataset = datasets[-1]
        writers = sorted({(item.config["generator_provider"], item.config["generator_model"])
                          for item in datasets if "embedding_profile" in item.config})
        config = {**config, "dataset_fingerprint": questions_fingerprint(cases),
                  "generators": [{"provider": provider, "model": model} for provider, model in writers]}
        run = Run(id=str(uuid4()), org_id=org_id, dataset_id=dataset.id, document_id=dataset.document_id,
                  revision=dataset.revision, scope=scope, status="queued", config=config,
                  cases=cases, corpus=[], summary={}, created_at=utc_now())
        job = EvaluationRepository.job(org_id, "evaluate", run.id, len(cases))
        session.add_all([run, job])
        session.flush()
        return {"run_id": run.id, "job_id": job.id}

    @staticmethod
    def _approved(session, org_id, dataset_id):
        return [row(c) for c in session.scalars(select(Case).where(
            Case.org_id == org_id, Case.dataset_id == dataset_id, Case.review_status == "approved")
            .order_by(Case.position, Case.id))]

    def create_run(self, org_id, dataset_id, scope, config):
        with self.write(org_id) as session:
            dataset = self.require(session, Dataset, org_id, dataset_id, "Evaluation resource not found.")
            if dataset.status != "ready":
                raise ServiceError(409, "Dataset is not ready.")
            return self._queue_run(session, org_id, [dataset], self._approved(session, org_id, dataset_id), scope, config)

    def create_run_for_document(self, org_id, document_id, scope, config):
        """Runs every approved question of a document, across all of its question sets (oldest set first).

        The run is filed under the newest set that contributed a question; the fingerprint, not that set, is what
        identifies the questions asked, so later runs on the same questions stay comparable."""
        with self.write(org_id) as session:
            datasets = session.scalars(select(Dataset).where(
                Dataset.org_id == org_id, Dataset.document_id == document_id, Dataset.status == "ready")
                .order_by(Dataset.created_at, Dataset.id)).all()
            cases = [row(c) for c in session.scalars(select(Case).join(
                Dataset, and_(Dataset.id == Case.dataset_id, Dataset.org_id == org_id)).where(
                    Case.org_id == org_id, Case.review_status == "approved",
                    Dataset.document_id == document_id, Dataset.status == "ready")
                .order_by(Dataset.created_at, Dataset.id, Case.position, Case.id))]
            included = {case["dataset_id"] for case in cases}
            return self._queue_run(session, org_id, [d for d in datasets if d.id in included], cases, scope, config)

    def delete_run(self, org_id, run_id):
        with self.write(org_id) as session:
            run = self.require(session, Run, org_id, run_id, "Evaluation resource not found.")
            jobs = (Job.org_id == org_id, Job.kind == "evaluate", Job.target_id == run_id)
            active_job = session.scalar(select(Job.id).where(*jobs, Job.status.in_(ACTIVE_JOB_STATUSES)).limit(1))
            if run.status in ACTIVE_JOB_STATUSES or active_job is not None:
                raise ServiceError(409, "Wait for the evaluation to finish before deleting this report.")
            session.execute(delete(Job).where(*jobs))
            session.delete(run)  # The database cascades to the report's question results.

    def update(self, model, org_id, identifier, **values):
        with self.write(org_id) as session:
            item = self.require(session, model, org_id, identifier, "Evaluation resource not found.")
            for key, value in values.items():
                setattr(item, key, value)

    def save_result(self, org_id, run_id, case_id, status, data):
        with self.write(org_id) as session:
            self.require(session, Run, org_id, run_id, "Evaluation resource not found.")
            session.add(Result(id=str(uuid4()), org_id=org_id, run_id=run_id, case_id=case_id, status=status, data=data))

    def claim(self, org_id, job_id):
        with self.write(org_id) as session:
            job = self.find(session, Job, org_id, job_id)
            if job is None or job.status != "queued":
                return None
            job.status = "running"
            job.attempts += 1
            return row(job)

    def queued_ids(self, org_id):
        with self.read() as session:
            return session.scalars(select(Job.id).where(Job.org_id == org_id, Job.status == "queued")
                                   .order_by(Job.created_at, Job.id)).all()

    def fail_queued(self, org_id, job_id, error):
        with self.write(org_id) as session:
            job = self.find(session, Job, org_id, job_id)
            # A lost broker reply can mean the worker already picked up the message.
            if job is None or job.status != "queued":
                return
            self._fail_job(session, org_id, job, error)

    @classmethod
    def _fail_job(cls, session, org_id, job, error):
        job.status = "failed"
        job.error = error
        job.finished_at = utc_now()
        target = cls.find(session, Dataset if job.kind == "generate" else Run, org_id, job.target_id)
        if target is not None:
            target.status = "failed"

    def recover(self, org_id):
        with self.write(org_id) as session:
            for job in session.scalars(select(Job).where(Job.org_id == org_id, Job.status == "running")):
                self._fail_job(session, org_id, job, "Interrupted by a worker restart. Retry this job; completed results are preserved.")

    def retry(self, org_id, job_id):
        with self.write(org_id) as session:
            job = self.require(session, Job, org_id, job_id, "Evaluation resource not found.")
            if job.status != "failed":
                raise ServiceError(409, "Only failed jobs can be retried.")
            job.status, job.error, job.finished_at = "queued", None, None
            target = self.require(session, Dataset if job.kind == "generate" else Run, org_id, job.target_id,
                                  "Evaluation resource not found.")
            target.status = "queued"
            return row(job)
