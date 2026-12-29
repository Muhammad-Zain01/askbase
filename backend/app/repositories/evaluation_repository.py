import hashlib
import json
import re

from sqlalchemy import case, delete, func, or_, select

from app.core.errors import ServiceError
from app.core.ids import new_id
from app.models.evaluation import EvaluationJob as Job
from app.models.evaluation import EvaluationQuestion as Question
from app.models.evaluation import EvaluationResult as Result
from app.models.evaluation import EvaluationRun as Run
from app.models.evaluation import EvaluationSettings
from app.models.visitor import VisitorExchange
from app.repositories.base import OrgRepository, row, utc_now

MAX_QUESTIONS = 500
ACTIVE = ("queued", "running")
FULL = f"An organization can have {MAX_QUESTIONS} evaluation questions. Delete some first."
NEEDS_ANSWER = "Write a good answer before you approve this question."
NOTHING_APPROVED = "Approve at least one question before running an evaluation."
INTERRUPTED = "Interrupted by a worker restart. Retry to continue. Finished work is kept."


def asked(question: Question) -> dict:
    """What a run copies of a question. The fingerprint is the same only while everything asked is the same."""
    content = {name: getattr(question, name) for name in ("question", "expects", "good_answer", "bad_answer", "expected_tool")}
    fingerprint = hashlib.sha256(json.dumps(list(content.values()), ensure_ascii=False).encode()).hexdigest()[:16]
    return {"id": question.id, "fingerprint": fingerprint, **content}


def same_words(question: str) -> str:
    """Equal for two questions that differ only in case, spaces or punctuation."""
    return re.sub(r"\W+", " ", question.casefold()).strip()


def settle(question: Question) -> None:
    """The rules that depend on more than one field of a question."""
    if question.expects == "not_covered":
        question.good_answer, question.sources = None, []
    elif question.status == "approved" and question.good_answer is None:
        raise ServiceError(422, NEEDS_ANSWER)


class EvaluationRepository(OrgRepository):

    # --- Questions ---------------------------------------------------------------------------------------------

    def questions(self, org_id: str, status: str | None, search: str | None, limit: int, offset: int) -> tuple[list[dict], int]:
        query = select(Question).where(Question.org_id == org_id)
        if status:
            query = query.where(Question.status == status)
        if search:
            query = query.where(Question.question.icontains(search, autoescape=True))
        newest = query.order_by(Question.created_at.desc(), Question.id).limit(limit).offset(offset)
        with self.read() as session:
            total = session.scalar(select(func.count()).select_from(query.subquery()))
            return [row(item) for item in session.scalars(newest)], total

    def question_counts(self, org_id: str) -> dict[str, int]:
        with self.read() as session:
            return dict(session.execute(select(Question.status, func.count()).where(Question.org_id == org_id)
                                        .group_by(Question.status)).all())

    def add_question(self, org_id: str, values: dict, exchange_id: str | None = None) -> dict:
        """Adds a question and, in the same transaction, links the conversation it came from."""
        with self.write(org_id) as session:
            self._require_room(session, org_id, 1)
            item = self._add(session, org_id, values)
            session.flush()
            if exchange_id is not None:
                exchange = self.require(session, VisitorExchange, org_id, exchange_id, "Visitor question not found.")
                if exchange.status == "pending" or exchange.evaluation_question_id:
                    raise ServiceError(409, "This question is pending or already in your evaluation questions.")
                exchange.evaluation_question_id = item.id
            return row(item)

    @staticmethod
    def _require_room(session, org_id: str, count: int) -> None:
        saved = session.scalar(select(func.count()).select_from(Question).where(Question.org_id == org_id))
        if saved + count > MAX_QUESTIONS:
            raise ServiceError(409, FULL)

    @staticmethod
    def _add(session, org_id: str, values: dict) -> Question:
        item = Question(id=new_id(), org_id=org_id, created_at=utc_now(), **values)
        settle(item)
        session.add(item)
        return item

    def question(self, org_id: str, question_id: str) -> dict:
        with self.read() as session:
            return row(self.require_question(session, org_id, question_id))

    def edit_question(self, org_id: str, question_id: str, values: dict) -> dict:
        with self.write(org_id) as session:
            item = self.require_question(session, org_id, question_id)
            for name, value in values.items():
                setattr(item, name, value)
            settle(item)
            session.flush()
            return row(item)

    def delete_question(self, org_id: str, question_id: str) -> None:
        with self.write(org_id) as session:
            session.delete(self.require_question(session, org_id, question_id))

    @classmethod
    def require_question(cls, session, org_id: str, question_id: str) -> Question:
        return cls.require(session, Question, org_id, question_id, "Question not found.")

    # --- Writing questions -------------------------------------------------------------------------------------

    def create_generation(self, org_id: str, title: str, documents: list[dict], count: int) -> str:
        """Queues writing `count` questions. Each document says how many of them are its own."""
        with self.write(org_id) as session:
            self._require_room(session, org_id, count)
            job = Job(id=new_id(), org_id=org_id, kind="generate", target_id=None, title=title, status="queued", completed=0,
                      total=len(documents), attempts=0, created_at=utc_now(), details={"documents": documents, "written": 0})
            session.add(job)
            return job.id

    def asked_about(self, org_id: str, filename: str) -> list[str]:
        """The questions whose good answer comes from this document."""
        with self.read() as session:
            saved = session.execute(select(Question.question, Question.sources).where(Question.org_id == org_id)
                                    .order_by(Question.created_at, Question.id))
            return [question for question, sources in saved if any(source["filename"] == filename for source in sources)]

    def save_written(self, org_id: str, job_id: str, questions: list[dict]) -> None:
        """Saves what is new and the job's progress together, so a retry never writes for a finished document again."""
        with self.write(org_id) as session:
            known = set(map(same_words, session.scalars(select(Question.question).where(Question.org_id == org_id))))
            new = {}
            for values in questions:
                key = same_words(values["question"])
                if key not in known:
                    new.setdefault(key, values)
            self._require_room(session, org_id, len(new))
            for values in new.values():
                self._add(session, org_id, {**values, "origin": "generated"})
            job = self.require_job(session, org_id, job_id)
            job.completed += 1
            job.details = {**job.details, "written": job.details["written"] + len(new)}

    # --- Runs and results --------------------------------------------------------------------------------------

    def create_run(self, org_id: str, target: str, title: str, config: dict) -> tuple[str, str]:
        """Copies the approved questions into a queued run, oldest first. Returns the ids of the run and its job."""
        with self.write(org_id) as session:
            questions = [asked(item) for item in session.scalars(select(Question).where(
                Question.org_id == org_id, Question.status == "approved").order_by(Question.created_at, Question.id))]
            if not questions:
                raise ServiceError(422, NOTHING_APPROVED)
            run = Run(id=new_id(), org_id=org_id, target=target, status="queued", config=config, questions=questions,
                      created_at=utc_now())
            job = Job(id=new_id(), org_id=org_id, kind="evaluate", target_id=run.id, title=title, status="queued",
                      completed=0, total=len(questions), attempts=0, created_at=utc_now())
            session.add_all([run, job])
            return run.id, job.id

    @staticmethod
    def _summaries(org_id: str):
        """Runs with their totals, counted from the results. Questions and answers stay in the database."""
        def verdicts(name):
            return func.count(Result.id).filter(Result.verdict == name).label(name)

        return (select(Run.id, Run.target, Run.status, Run.created_at, Run.config["judge"].label("judge"),
                       func.json_array_length(Run.questions).label("total"),
                       *map(verdicts, ("passed", "failed", "not_graded")),
                       func.count(Result.id).filter(Result.ask_again).label("ask_again"))
                .outerjoin(Result, (Result.run_id == Run.id) & (Result.org_id == org_id))
                .where(Run.org_id == org_id).group_by(Run.id))

    def runs(self, org_id: str, limit: int, offset: int) -> list[dict]:
        with self.read() as session:
            return [dict(item) for item in session.execute(
                self._summaries(org_id).order_by(Run.created_at.desc(), Run.id).limit(limit).offset(offset)).mappings()]

    def run(self, org_id: str, run_id: str) -> dict:
        with self.read() as session:
            found = session.execute(self._summaries(org_id).where(Run.id == run_id)).mappings().one_or_none()
        if found is None:
            raise ServiceError(404, "Report not found.")
        return dict(found)

    def saved_run(self, org_id: str, run_id: str) -> dict:
        """Everything a run was made with."""
        with self.read() as session:
            return row(self.require_run(session, org_id, run_id))

    def set_draft_hash(self, org_id: str, run_id: str, draft_hash: str) -> None:
        with self.write(org_id) as session:
            self.require_run(session, org_id, run_id).draft_hash = draft_hash

    def delete_run(self, org_id: str, run_id: str) -> None:
        with self.write(org_id) as session:
            run = self.require_run(session, org_id, run_id)
            if run.status in ACTIVE:
                raise ServiceError(409, "Wait for the evaluation to finish before deleting this report.")
            session.execute(delete(Job).where(Job.org_id == org_id, Job.target_id == run_id))
            session.delete(run)  # The database removes its results.

    @classmethod
    def require_run(cls, session, org_id: str, run_id: str) -> Run:
        return cls.require(session, Run, org_id, run_id, "Report not found.")

    def result_lines(self, org_id: str, run_id: str) -> list[dict]:
        """The finished questions of a run in the order they were asked, without the answers."""
        with self.read() as session:
            questions = self.require_run(session, org_id, run_id).questions
            graded = {item.question_id: item for item in session.execute(
                select(Result.question_id, Result.verdict, Result.summary, Result.problems).where(
                    Result.org_id == org_id, Result.run_id == run_id))}
        return [{"question_id": item["id"], "question": item["question"], "fingerprint": item["fingerprint"],
                 "verdict": graded[item["id"]].verdict, "summary": graded[item["id"]].summary,
                 "problems": graded[item["id"]].problems}
                for item in questions if item["id"] in graded]

    def results(self, org_id: str, run_id: str, question_ids: list[str]) -> list[dict]:
        """Whole results, in the order of the ids."""
        with self.read() as session:
            questions = {item["id"]: item for item in self.require_run(session, org_id, run_id).questions}
            found = {item.question_id: item for item in session.scalars(select(Result).where(
                Result.org_id == org_id, Result.run_id == run_id, Result.question_id.in_(question_ids)))}
        return [{**questions[key], "question_id": key, "verdict": found[key].verdict, "summary": found[key].summary,
                 "problems": found[key].problems, "cause": found[key].cause, **found[key].data} for key in question_ids if key in found]

    def save_result(self, org_id: str, job_id: str, run_id: str, question_id: str, values: dict) -> None:
        """A result and the job's progress are saved together, so a retry never asks a finished question again."""
        with self.write(org_id) as session:
            self.require_job(session, org_id, job_id).completed += 1
            session.add(Result(id=new_id(), org_id=org_id, run_id=run_id, question_id=question_id, **values))

    # --- Settings ----------------------------------------------------------------------------------------------

    def settings(self, org_id: str) -> dict:
        with self.read() as session:
            item = session.get(EvaluationSettings, org_id)
            if item is None:
                raise ServiceError(409, "The evaluation configuration is unavailable.")
            return row(item, exclude={"org_id"})

    def save_settings(self, org_id: str, provider: str, model: str) -> None:
        with self.write(org_id) as session:
            session.merge(EvaluationSettings(org_id=org_id, provider=provider, model=model))

    # --- Jobs --------------------------------------------------------------------------------------------------

    @classmethod
    def require_job(cls, session, org_id: str, job_id: str) -> Job:
        return cls.require(session, Job, org_id, job_id, "Job not found.")

    def job(self, org_id: str, job_id: str) -> dict:
        with self.read() as session:
            return row(self.require_job(session, org_id, job_id))

    def job_overview(self, org_id: str, history_limit: int) -> list[dict]:
        """All active jobs and the latest finished ones."""
        active = Job.status.in_(ACTIVE)
        finished = select(Job.id).where(Job.org_id == org_id, ~active).order_by(
            Job.finished_at.desc(), Job.created_at.desc(), Job.id).limit(history_limit)
        order = case((Job.status == "running", 0), (Job.status == "queued", 1), else_=2)
        with self.read() as session:
            return [row(job) for job in session.scalars(
                select(Job).where(Job.org_id == org_id, or_(active, Job.id.in_(finished)))
                .order_by(order, Job.finished_at.desc(), Job.created_at.desc(), Job.id))]

    def queued_ids(self, org_id: str) -> list[str]:
        with self.read() as session:
            return list(session.scalars(select(Job.id).where(Job.org_id == org_id, Job.status == "queued")
                                        .order_by(Job.created_at, Job.id)))

    @classmethod
    def _move(cls, session, job: Job, status: str, error: str | None = None) -> None:
        """A job and its run always change state together."""
        job.status, job.error = status, error
        job.finished_at = None if status in ACTIVE else utc_now()
        if job.target_id and (run := cls.find(session, Run, job.org_id, job.target_id)):
            run.status = status

    def claim(self, org_id: str, job_id: str) -> dict | None:
        with self.write(org_id) as session:
            job = self.find(session, Job, org_id, job_id)
            if job is None or job.status != "queued":
                return None
            self._move(session, job, "running")
            job.attempts += 1
            return row(job)

    def finish(self, org_id: str, job_id: str, error: str | None) -> None:
        with self.write(org_id) as session:
            self._move(session, self.require_job(session, org_id, job_id), "failed" if error else "completed", error)

    def fail_queued(self, org_id: str, job_id: str, error: str) -> None:
        with self.write(org_id) as session:
            job = self.find(session, Job, org_id, job_id)
            # A lost broker reply can mean the worker already picked up the message.
            if job is not None and job.status == "queued":
                self._move(session, job, "failed", error)

    def recover(self, org_id: str) -> None:
        with self.write(org_id) as session:
            for job in session.scalars(select(Job).where(Job.org_id == org_id, Job.status == "running")):
                self._move(session, job, "failed", INTERRUPTED)

    def retry(self, org_id: str, job_id: str) -> None:
        with self.write(org_id) as session:
            job = self.require_job(session, org_id, job_id)
            again = 0
            if job.kind == "evaluate" and job.status not in ACTIVE:
                # A question that met a service outage counts as not asked.
                again = session.execute(delete(Result).where(
                    Result.org_id == org_id, Result.run_id == job.target_id, Result.ask_again)).rowcount
                job.completed -= again
            if job.status != "failed" and not again:
                raise ServiceError(409, "Only failed jobs can be retried.")
            self._move(session, job, "queued")
