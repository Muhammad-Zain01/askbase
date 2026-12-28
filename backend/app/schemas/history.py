from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.channels import ChannelKind
from app.schemas.evaluation import AnswerText, Expects, QuestionText, Source
from app.schemas.rag import EvidenceKind

AnswerStatus = Literal["pending", "answered", "conversation", "no_answer"]


class FeedbackInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: Literal["up", "down"]


class ExchangeSource(BaseModel):
    kind: EvidenceKind = "indexed"
    document_id: str | None
    filename: str
    source_title: str | None
    source_url: str | None
    page: int | None
    chunk: int
    # The position in the exchange's `steps` of the call that found it. None when that was not recorded.
    step: int | None = None


class ExchangeStep(BaseModel):
    """One tool call behind an answer. What it gave back is loaded on its own."""

    name: str
    label: str | None = None
    provider: str | None = None
    status: Literal["complete", "failed"]
    count: int | None = None
    elapsed: int | None = None


class ServiceReply(BaseModel):
    """What a service said when it refused a call."""

    status: int
    text: str | None
    # Why there is no text: only admins may read it, or it held a credential and was not saved.
    withheld: Literal["role", "credential"] | None = None


class StepResponse(BaseModel):
    """What one tool call gave back."""

    # What the assistant was given. None when the answer was saved before responses were kept.
    response: str | None
    reply: ServiceReply | None


class ExchangePassage(BaseModel):
    text: str


class ExchangeResponse(BaseModel):
    id: str
    conversation_id: str
    channel_kind: ChannelKind
    # The channel while it exists. None once it was removed: the conversation stays, shown by its kind.
    channel_id: str | None
    channel_name: str | None
    # The API key that asked, while its record exists.
    key_name: str | None = None
    version: int
    question: str
    answer: str
    status: AnswerStatus
    # True when the documents did not answer: the questions worth turning into content or into tests.
    unanswered: bool
    sources: list[ExchangeSource]
    # The tool calls in order. Empty when the answer used none, was saved before they were recorded, or activity is
    # hidden from the workspace.
    steps: list[ExchangeStep]
    feedback: Literal["up", "down"] | None
    # The reply was written but may not have reached the person. Only owners and admins also read why.
    delivery_failed: bool = False
    delivery_reason: str | None = None
    # The evaluation question this exchange was turned into, while that question exists.
    evaluation_question_id: str | None
    # What an evaluation of this question will miss: it reads the knowledge only, and asks one question by itself.
    used_other_tools: bool
    follow_up: bool
    created_at: str


class ExchangePage(BaseModel):
    items: list[ExchangeResponse]
    total: int
    # Versions that have answered visitors, for the version filter.
    versions: list[int]


ConversationStatus = Literal["live", "ended"]


class ConversationSummary(BaseModel):
    id: str
    title: str
    # Where the conversation began.
    channel_kind: ChannelKind
    channel_id: str | None
    channel_name: str | None
    last_activity_at: str
    exchange_count: int
    helpful_count: int
    unhelpful_count: int
    status: ConversationStatus


class ConversationPage(BaseModel):
    items: list[ConversationSummary]
    total: int


class ConversationResponse(BaseModel):
    status: ConversationStatus
    exchanges: list[ExchangeResponse]


class PromoteInput(BaseModel):
    """Turns a visitor question into a pending evaluation question. A person says whether the answer was good.

    The answer itself is never sent: it is copied from the saved exchange. After a bad answer a person can give the
    right one, or leave it for later."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    question: QuestionText
    was_good: bool
    expects: Expects = "answer"
    good_answer: AnswerText | None = None
    sources: list[Source] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def correct_only_a_bad_answer(self) -> Self:
        if self.was_good and (self.expects != "answer" or self.good_answer or self.sources):
            raise ValueError("A good answer is saved as it was given.")
        return self
