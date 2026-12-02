import hashlib
import json
from contextlib import contextmanager
from uuid import uuid4

from sqlalchemy import and_, case, delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import ServiceError
from app.models.evaluation import EvaluationDataset as Dataset, EvaluationCase as Case, EvaluationRun as Run, EvaluationResult as Result, EvaluationJob as Job, EvaluationSettings
from app.repositories.document_repository import utc_now

MAX_CASES_PER_DATASET = 100
REVIEW_STATUSES = ('pending', 'approved', 'rejected')
ACTIVE_JOB_STATUSES = ('queued', 'running')


# Columns used only for ordering. They stay out of API responses and of the saved run snapshots, so clients that send a
# case back to edit it, and reports written before the column existed, keep exactly the same shape.
INTERNAL_COLUMNS = {"position"}


def row(value):
    return {column.key: getattr(value, column.key) for column in value.__table__.columns if column.key not in INTERNAL_COLUMNS}


def questions_fingerprint(cases):
    """A short hash of what a run asks: the questions, expected answers and evidence, in order.

    Two runs with the same fingerprint asked exactly the same thing, even if the dataset's revision number moved
    in between (for example because an unapproved question was edited).
    """
    payload = [[c["kind"], c["question"], c["reference_answer"],
                [[e["text"], e.get("page"), e.get("chunk")] for e in c["evidence"]]] for c in cases]
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False).encode()).hexdigest()[:16]


class EvaluationRepository:
    def __init__(self, engine):
        self.engine = engine

    @contextmanager
    def write(self):
        with self.engine.connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as session, session.begin():
                yield session

    @staticmethod
    def require(session, model, identifier):
        item = session.get(model, identifier)
        if item is None:
            raise ServiceError(404, "Evaluation resource not found.")
        return item

    def get(self, model, identifier):
        with Session(self.engine) as session:
            return row(self.require(session, model, identifier))

    def list(self, model, filters=None, limit=100, offset=0):
        query = select(model).filter_by(**(filters or {}))
        query = query.order_by(model.created_at.desc(), model.id) if hasattr(model, "created_at") else query.order_by(model.id)
        with Session(self.engine) as session:
            return [row(item) for item in session.scalars(query.limit(limit).offset(offset))]

    def job_overview(self, history_limit):
        """All active jobs and the latest finished jobs, with their document names from saved snapshots."""
        active = Job.status.in_(ACTIVE_JOB_STATUSES)
        history = select(Job.id).where(~active).order_by(Job.finished_at.desc(), Job.created_at.desc(), Job.id).limit(history_limit)
        dataset_id = case((Job.kind == 'generate', Job.target_id), else_=Run.dataset_id)
        order = case((Job.status == 'running', 0), (Job.status == 'queued', 1), else_=2)
        query = (
            select(Job, Dataset.document_id, Dataset.source['filename'].as_string())
            .outerjoin(Run, and_(Job.kind == 'evaluate', Job.target_id == Run.id))
            .outerjoin(Dataset, Dataset.id == dataset_id)
            .where(or_(active, Job.id.in_(history)))
            .order_by(order, Job.finished_at.desc(), Job.created_at.desc(), Job.id)
        )
        with Session(self.engine) as session:
            return [{**row(job), 'document_id': document_id, 'document_name': name}
                    for job, document_id, name in session.execute(query)]

    def cases(self, dataset_id, limit=MAX_CASES_PER_DATASET, offset=0):
        """A dataset's questions in the order they were added."""
        with Session(self.engine) as session:
            self.require(session, Dataset, dataset_id)
            query = select(Case).where(Case.dataset_id == dataset_id).order_by(Case.position, Case.id)
            return [row(item) for item in session.scalars(query.limit(limit).offset(offset))]

    @staticmethod
    def _filtered(query, document_id=None, review_status=None, kind=None, search=None):
        if document_id:
            query = query.where(Dataset.document_id == document_id)
        if review_status:
            query = query.where(Case.review_status == review_status)
        if kind:
            query = query.where(Case.kind == kind)
        if search:
            query = query.where(Case.question.contains(search, autoescape=True))
        return query

    def questions(self, document_id=None, review_status=None, kind=None, search=None, limit=50, offset=0):
        """Questions from every dataset, newest set first and in dataset order, each with the document it belongs to."""
        base = select(Case, Dataset.document_id, Dataset.source, Dataset.created_at).join(Dataset, Case.dataset_id == Dataset.id)
        base = self._filtered(base, document_id, review_status, kind, search)
        with Session(self.engine) as session:
            total = session.scalar(select(func.count()).select_from(base.subquery()))
            rows = session.execute(base.order_by(Dataset.created_at.desc(), Case.position, Case.id).limit(limit).offset(offset)).all()
        items = [{**row(case), "document_id": owner, "document_name": source.get("filename"), "dataset_created_at": created}
                 for case, owner, source, created in rows]
        return items, total

    def question_overview(self, document_id=None):
        """How many questions are in each review state (for the chosen document), and which documents have questions."""
        counts = dict.fromkeys(REVIEW_STATUSES, 0)
        with Session(self.engine) as session:
            joined = select(Case.review_status, func.count()).join(Dataset, Case.dataset_id == Dataset.id)
            if document_id:
                joined = joined.where(Dataset.document_id == document_id)
            counts.update(dict(session.execute(joined.group_by(Case.review_status)).all()))
            per_document = session.execute(
                select(Dataset.document_id, Dataset.source, Dataset.created_at, Case.review_status, func.count())
                .join(Dataset, Case.dataset_id == Dataset.id).group_by(Dataset.document_id, Dataset.id, Case.review_status)).all()
        documents = {}
        for owner, source, created, status, count in per_document:
            entry = documents.setdefault(owner, {"document_id": owner, "document_name": source.get("filename"), "total": 0, "approved": 0})
            entry["total"] += count
            entry["approved"] += count if status == "approved" else 0
        return counts, sorted(documents.values(), key=lambda d: d["document_name"] or "")

    def latest_ready_dataset(self, document_id):
        with Session(self.engine) as session:
            dataset = session.scalar(select(Dataset).where(Dataset.document_id == document_id, Dataset.status == "ready")
                                     .order_by(Dataset.created_at.desc()).limit(1))
            return row(dataset) if dataset else None

    def create_manual_dataset(self, document, passages, config):
        """A question set with no generation behind it, for questions written by hand."""
        dataset_id = str(uuid4())
        with self.write() as session:
            session.add(Dataset(id=dataset_id, document_id=document["id"], name="Manual questions", revision=1, status="ready",
                                source={**document, "passages": passages}, config=config, created_at=utc_now()))
        return dataset_id

    def results(self, run_id, limit=100, offset=0):
        """A run's results in the order its questions were asked (not by random id)."""
        with Session(self.engine) as session:
            run = self.require(session, Run, run_id)
            order = {case["id"]: index for index, case in enumerate(run.cases)}
            found = [row(item) for item in session.scalars(select(Result).where(Result.run_id == run_id))]
        found.sort(key=lambda item: (order.get(item["case_id"], len(order)), item["id"]))
        return found[offset:offset + limit]

    def settings(self, defaults=None):
        with self.write() as session:
            item = session.get(EvaluationSettings, 1)
            if item is None:
                item = EvaluationSettings(id=1, values=defaults)
                session.add(item)
            return item.values

    def save_settings(self, values):
        with self.write() as session:
            session.merge(EvaluationSettings(id=1, values=values))
        return values

    @staticmethod
    def job(kind, target_id, total):
        return Job(id=str(uuid4()), kind=kind, target_id=target_id, status="queued", completed=0,
                   total=total, attempts=0, created_at=utc_now())

    def create_dataset(self, document, body, config):
        dataset = Dataset(id=str(uuid4()), document_id=document["id"], name=body.name,
                          revision=1, status="queued", source=document, config=config, created_at=utc_now())
        job = self.job("generate", dataset.id, config["question_count"])
        with self.write() as session:
            session.add_all([dataset, job])
            session.flush()
            return {"dataset_id": dataset.id, "job_id": job.id}

    @staticmethod
    def next_position(session, dataset_id):
        return (session.scalar(select(func.max(Case.position)).where(Case.dataset_id == dataset_id)) or 0) + 1

    def save_cases(self, dataset_id, cases):
        with self.write() as session:
            dataset = self.require(session, Dataset, dataset_id)
            position = self.next_position(session, dataset_id)
            for offset, case in enumerate(cases):
                session.add(Case(id=str(uuid4()), dataset_id=dataset_id, position=position + offset, **case))
            dataset.status = "ready"

    def edit_case(self, dataset_id, values, case_id=None):
        with self.write() as session:
            dataset = self.require(session, Dataset, dataset_id)
            if dataset.status != "ready":
                raise ServiceError(409, "Wait for dataset generation to finish.")
            if case_id:
                item = self.require(session, Case, case_id)
                if item.dataset_id != dataset_id:
                    raise ServiceError(404, "Case does not belong to this dataset.")
                # Saving what is already saved is not an edit, so it must not start a new revision.
                if all(getattr(item, key) == value for key, value in values.items()):
                    return row(item)
                for key, value in values.items():
                    setattr(item, key, value)
            else:
                if session.scalar(select(Case.id).where(Case.dataset_id == dataset_id).offset(MAX_CASES_PER_DATASET - 1).limit(1)):
                    raise ServiceError(409, f"A dataset supports at most {MAX_CASES_PER_DATASET} cases.")
                item = Case(id=str(uuid4()), dataset_id=dataset_id, position=self.next_position(session, dataset_id), **values)
                session.add(item)
            dataset.revision += 1
            session.flush()
            return row(item)

    def delete_case(self, case_id):
        with self.write() as session:
            case = self.require(session, Case, case_id)
            dataset = self.require(session, Dataset, case.dataset_id)
            if dataset.status != "ready":
                raise ServiceError(409, "Only questions in a ready dataset can be deleted.")
            session.delete(case)
            dataset.revision += 1

    @staticmethod
    def _queue_run(session, dataset, cases, scope, config):
        if not cases:
            raise ServiceError(422, "Approve at least one question before running an evaluation.")
        config = {**config, "dataset_fingerprint": questions_fingerprint(cases)}
        run = Run(id=str(uuid4()), dataset_id=dataset.id, document_id=dataset.document_id,
                  revision=dataset.revision, scope=scope, status="queued", config=config,
                  cases=cases, corpus=[], summary={}, created_at=utc_now())
        job = EvaluationRepository.job("evaluate", run.id, len(cases))
        session.add_all([run, job])
        session.flush()
        return {"run_id": run.id, "job_id": job.id}

    def _approved(self, session, dataset_id):
        return [row(c) for c in session.scalars(select(Case).where(
            Case.dataset_id == dataset_id, Case.review_status == "approved").order_by(Case.position, Case.id))]

    def create_run(self, dataset_id, scope, config):
        with self.write() as session:
            dataset = self.require(session, Dataset, dataset_id)
            if dataset.status != "ready":
                raise ServiceError(409, "Dataset is not ready.")
            return self._queue_run(session, dataset, self._approved(session, dataset_id), scope, config)

    def create_run_for_document(self, document_id, scope, config):
        """Runs every approved question of a document, across all of its question sets (oldest set first).

        The run is filed under the newest set that contributed a question; the fingerprint, not that set, is what
        identifies the questions asked, so later runs on the same questions stay comparable."""
        with self.write() as session:
            datasets = session.scalars(select(Dataset).where(Dataset.document_id == document_id, Dataset.status == "ready")
                                       .order_by(Dataset.created_at, Dataset.id)).all()
            cases, anchor = [], None
            for dataset in datasets:
                approved = self._approved(session, dataset.id)
                if approved:
                    cases.extend(approved)
                    anchor = dataset
            if anchor is None:
                raise ServiceError(422, "Approve at least one question before running an evaluation.")
            return self._queue_run(session, anchor, cases, scope, config)

    def delete_run(self, run_id):
        with self.write() as session:
            run = self.require(session, Run, run_id)
            jobs = (Job.kind == "evaluate", Job.target_id == run_id)
            active_job = session.scalar(select(Job.id).where(*jobs, Job.status.in_(ACTIVE_JOB_STATUSES)).limit(1))
            if run.status in ACTIVE_JOB_STATUSES or active_job is not None:
                raise ServiceError(409, "Wait for the evaluation to finish before deleting this report.")
            session.execute(delete(Job).where(*jobs))
            session.delete(run)  # SQLite cascades to the report's question results.

    def update(self, model, identifier, **values):
        with self.write() as session:
            item = self.require(session, model, identifier)
            for key, value in values.items():
                setattr(item, key, value)

    def save_result(self, run_id, case_id, status, data):
        with self.write() as session:
            session.add(Result(id=str(uuid4()), run_id=run_id, case_id=case_id, status=status, data=data))

    def claim(self, job_id=None):
        with self.write() as session:
            query = select(Job).where(Job.status == "queued")
            if job_id is not None:
                query = query.where(Job.id == job_id)
            job = session.scalar(query.order_by(Job.created_at, Job.id).limit(1))
            if job is None:
                return None
            job.status = "running"
            job.attempts += 1
            return row(job)

    def queued_ids(self):
        with Session(self.engine) as session:
            return session.scalars(select(Job.id).where(Job.status == "queued").order_by(Job.created_at, Job.id)).all()

    def fail_queued(self, job_id, error):
        with self.write() as session:
            job = session.get(Job, job_id)
            # A lost broker reply can mean the worker already picked up the message.
            if job is None or job.status != "queued":
                return
            self._fail_job(session, job, error)

    @staticmethod
    def _fail_job(session, job, error):
        job.status = "failed"
        job.error = error
        job.finished_at = utc_now()
        target = session.get(Dataset if job.kind == "generate" else Run, job.target_id)
        if target is not None:
            target.status = "failed"

    def recover(self):
        with self.write() as session:
            for job in session.scalars(select(Job).where(Job.status == "running")):
                self._fail_job(session, job, "Interrupted by a worker restart. Retry this job; completed results are preserved.")

    def retry(self, job_id):
        with self.write() as session:
            job = self.require(session, Job, job_id)
            if job.status != "failed":
                raise ServiceError(409, "Only failed jobs can be retried.")
            job.status, job.error, job.finished_at = "queued", None, None
            target = self.require(session, Dataset if job.kind == "generate" else Run, job.target_id)
            target.status = "queued"
            return row(job)
