from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.providers import PROVIDERS
from app.schemas.model_roles import ChatModel
from app.schemas.rag import Citation
from app.schemas.settings import PipelineSettings

# What a person expects: a certain answer, or that the assistant says the knowledge does not cover it.
Expects = Literal["answer", "not_covered"]
QuestionStatus = Literal["pending", "approved"]
Origin = Literal["generated", "conversation", "written", "agent"]
Verdict = Literal["passed", "failed"]
# "not_graded" is about the test and says nothing about the assistant.
ResultVerdict = Literal["passed", "failed", "not_graded"]
Cause = Literal["answer", "search", "conflict", "wrong", "missing"]
RunStatus = Literal["queued", "running", "completed", "failed"]

MAX_ANSWER = 8000
QuestionText = Annotated[str, Field(min_length=1, max_length=1000)]
AnswerText = Annotated[str, Field(min_length=1, max_length=MAX_ANSWER)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# Questions

class Source(Body):
    """Where a good answer comes from. A copy, so it outlives the document."""

    filename: str = Field(min_length=1)
    page: int | None = None
    quote: str = Field(min_length=1, max_length=16000)


class AskedQuestion(BaseModel):
    """A question and what a person expects from the assistant."""

    question: QuestionText
    expects: Expects
    good_answer: AnswerText | None = None
    bad_answer: AnswerText | None = None


class QuestionInput(Body):
    question: QuestionText
    expects: Expects = "answer"
    good_answer: AnswerText | None = None
    sources: list[Source] = Field(default_factory=list, max_length=30)
    status: QuestionStatus = "pending"


class NewQuestion(QuestionInput):
    """A question as it is first saved. Only AskBase sets a bad answer: a copy of what the assistant once said."""

    bad_answer: AnswerText | None = None


class GenerateInput(Body):
    document_ids: list[str] = Field(min_length=1, max_length=1000)
    count: int = Field(ge=1, le=50)


class GenerationStarted(BaseModel):
    job_id: str


class QuestionToAnswer(Body):
    question: QuestionText


class DraftedGoodAnswer(BaseModel):
    # None when the documents do not cover the question.
    good_answer: AnswerText | None
    sources: list[Source]


class Question(AskedQuestion):
    id: str
    sources: list[Source]
    origin: Origin
    status: QuestionStatus
    created_at: str


class QuestionCounts(BaseModel):
    pending: int = 0
    approved: int = 0


class QuestionPage(BaseModel):
    items: list[Question]
    # How many match the filters. The counts ignore them.
    total: int
    counts: QuestionCounts


# Runs

class RunCreate(Body):
    # The knowledge to test: the draft, the latest version, or one version such as v2.
    target: str = "draft"


class RunStarted(BaseModel):
    run_id: str
    job_id: str


class RunQuestion(AskedQuestion):
    """A question as a run asks it, copied when the run is made."""

    id: str
    # The same in two runs only when the question and everything expected of it are the same.
    fingerprint: str


class RunConfig(BaseModel):
    """What shapes a report, frozen when the run is made."""

    judge: ChatModel
    settings: PipelineSettings
    # Hashes and limits that must still hold when a stopped run continues.
    conditions: dict[str, str | int]


class Run(BaseModel):
    id: str
    target: str
    status: RunStatus
    created_at: str
    judge: ChatModel
    total: int
    passed: int
    failed: int
    not_graded: int


class TestedAnswer(BaseModel):
    """What the assistant answered, and what it had read."""

    __test__ = False  # Not a pytest class.

    answer: str
    citations: list[Citation]
    passages: list[Citation]
    searched: bool
    latency_ms: int


class CausePassage(Citation):
    """A passage behind a likely cause. It states the good answer, or it says something else about it."""

    agrees: bool


class LikelyCause(BaseModel):
    cause: Cause
    passages: list[CausePassage]


class Graded(BaseModel):
    verdict: ResultVerdict
    reason: str
    cause: Cause | None = None
    cause_passages: list[CausePassage] = []
    # None when the assistant gave no answer.
    tested: TestedAnswer | None = None


class ResultLine(BaseModel):
    question_id: str
    question: str
    fingerprint: str
    verdict: ResultVerdict
    cause: Cause | None


class Result(ResultLine, AskedQuestion, Graded):
    pass


class Job(BaseModel):
    id: str
    kind: Literal["generate", "evaluate"]
    # The report of an evaluation.
    target_id: str | None
    title: str
    status: RunStatus
    completed: int
    total: int
    attempts: int
    error: str | None
    created_at: str
    finished_at: str | None


# Settings

class EvaluationModelChoice(ChatModel):
    """The one model that writes questions, drafts good answers and judges."""

    @model_validator(mode="after")
    def can_evaluate(self):
        if "evaluation" not in PROVIDERS[self.provider].roles:
            raise ValueError("Choose a provider that supports evaluations.")
        return self
