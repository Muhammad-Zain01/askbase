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
# "not_graded" is about the test and says nothing about the assistant.
ResultVerdict = Literal["passed", "failed", "not_graded"]
# What a test does with a call of a tool: send it, or stop it and give the agent a practice reply.
ToolMode = Literal["real", "works", "fails", "reply"]
# Why an answer failed. "replaced": AskBase could not show the model's reply, so customers would see another text.
Problem = Literal["missed", "wrong", "tool", "replaced"]
Cause = Literal["answer", "search", "conflict", "wrong", "missing"]
RunStatus = Literal["queued", "running", "completed", "failed"]

MAX_ANSWER = 8000
MAX_TOOL_REPLY_BYTES = 8000
QuestionText = Annotated[str, Field(min_length=1, max_length=1000)]
DetailText = Annotated[str, Field(min_length=1, max_length=1000)]
AnswerText = Annotated[str, Field(min_length=1, max_length=MAX_ANSWER)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# Questions

class Source(Body):
    """Where a good answer comes from. A copy, so it outlives the document."""

    filename: str = Field(min_length=1)
    page: int | None = None
    quote: str = Field(min_length=1, max_length=16000)


class ToolExpectation(Body):
    """The tool a correct reply uses, and the details it must send. Only the details given here are checked."""

    key: str = Field(min_length=1, max_length=200)
    details: dict[str, DetailText] = Field(default_factory=dict, max_length=30)


class ExpectedTool(ToolExpectation):
    # A copy, so a question still says what it expected once the tool is gone.
    label: str


class AskedQuestion(BaseModel):
    """A question and what a person expects from the assistant."""

    question: QuestionText
    expects: Expects
    good_answer: AnswerText | None = None
    bad_answer: AnswerText | None = None
    expected_tool: ExpectedTool | None = None


class QuestionInput(Body):
    question: QuestionText
    expects: Expects = "answer"
    good_answer: AnswerText | None = None
    expected_tool: ToolExpectation | None = None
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


class RunTool(BaseModel):
    """A tool the agent has in a run, and what the run does with its calls."""

    key: str
    label: str
    changes_data: bool
    mode: ToolMode


class RunConfig(BaseModel):
    """What shapes a report, frozen when the run is made."""

    judge: ChatModel
    tools: list[RunTool]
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
    # How many of those a service outage caused. Continue asks them again.
    ask_again: int


class ToolUse(BaseModel):
    """One call the agent made in a test, as the report shows it."""

    key: str
    label: str
    mode: ToolMode
    sent: dict
    # The call was accepted, so the tool answered it.
    ok: bool = False
    # What the agent read: the answer of the tool, or why the call was refused before it was made.
    returned: str | None = None

    @property
    def accepted(self) -> bool:
        """Whether the agent did its part. On "Practice: fails" the call was told to fail."""
        return self.ok or (self.mode == "fails" and self.returned is None)


class TestedAnswer(BaseModel):
    """What the assistant answered, and what it had read."""

    __test__ = False  # Not a pytest class.

    # What customers would see.
    answer: str
    # The model's own words, when AskBase replaced them.
    original: str | None = None
    citations: list[Citation]
    passages: list[Citation]
    searched: bool
    tools: list[ToolUse]


class CausePassage(Citation):
    """A passage behind a likely cause. It states the good answer, or it says something else about it."""

    agrees: bool


class LikelyCause(BaseModel):
    cause: Cause
    passages: list[CausePassage]


class Gap(BaseModel):
    """The answer beside the good answer, in short items."""

    right: list[str]
    missed: list[str]
    wrong: list[str]
    # Said without any source. A warning: it does not fail the answer.
    made_up: list[str]


class DetailCheck(BaseModel):
    label: str
    expected: str
    # None when the agent left it out.
    sent: str | None
    ok: bool


class ToolCheck(BaseModel):
    """What the agent did with the expected tool. Both are empty for a question that names none."""

    problems: list[str] = []
    details: list[DetailCheck] = []


class Graded(BaseModel):
    verdict: ResultVerdict
    # One line: what went wrong, or why it could not be graded. Empty when it passed.
    summary: str
    problems: list[Problem] = []
    ask_again: bool = False
    gap: Gap | None = None
    tool_check: ToolCheck = ToolCheck()
    warnings: list[str] = []
    cause: Cause | None = None
    cause_passages: list[CausePassage] = []
    # None when the assistant gave no answer.
    tested: TestedAnswer | None = None


class ResultLine(BaseModel):
    question_id: str
    question: str
    fingerprint: str
    verdict: ResultVerdict
    summary: str
    problems: list[Problem]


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


# Tools in tests

class ToolField(BaseModel):
    """A detail that the agent fills in."""

    name: str
    label: str


class ToolSetting(BaseModel):
    """What tests do with one tool of the agent."""

    key: str
    label: str
    # The application the tool belongs to. None for the knowledge.
    app: str | None
    changes_data: bool
    # Empty for a tool that tests never use.
    choices: list[ToolMode]
    mode: ToolMode | None
    reply: str | None = None
    # A person chose Real, and the key, the address or the tool changed since.
    reset: bool = False
    # What a question can expect it to send.
    fields: list[ToolField] = []


class ToolSettingChange(Body):
    mode: ToolMode
    reply: str | None = None
    # A person read that every run changes real records.
    confirmed: bool = False

    @model_validator(mode="after")
    def reply_belongs_to_its_mode(self):
        if self.mode != "reply":
            self.reply = None
        elif not self.reply:
            raise ValueError("Write the reply the agent should get.")
        elif len(self.reply.encode()) > MAX_TOOL_REPLY_BYTES:
            raise ValueError(f"Use at most {MAX_TOOL_REPLY_BYTES:,} bytes for the reply.")
        return self


# Settings

class EvaluationModelChoice(ChatModel):
    """The one model that writes questions, drafts good answers and judges."""

    @model_validator(mode="after")
    def can_evaluate(self):
        if "evaluation" not in PROVIDERS[self.provider].roles:
            raise ValueError("Choose a provider that supports evaluations.")
        return self
