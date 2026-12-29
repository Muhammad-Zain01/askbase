"""What an agent sends to and receives from each tool.

Every output is a list of fields chosen for agents. A field added for the web page never reaches an agent by itself, and
nothing here may hold a credential, an allow list, a contact, a webhook address, a tool call or a service's reply."""
from datetime import date, datetime
from decimal import Decimal
from typing import Generic, Literal, Self, TypeVar

from pydantic import BaseModel, ConfigDict, Field, field_serializer, model_validator

from app.schemas.channels import MAX_INSTRUCTIONS, ChannelKind, ChannelStatus
from app.schemas.evaluation import (
    AnswerText, Cause, DetailText, Expects, Gap, QuestionCounts, QuestionText, ResultVerdict, RunStatus, ToolMode,
)
from app.schemas.history import AnswerStatus
from app.schemas.version import NAME_MAX, NOTE_MAX

PAGE = 25
MAX_PAGE = 50
# Shown of a long text in a list. A tool that reads one thing gives all of it.
SHORT = 200
# The most of one stored text, such as an answer or a passage, in any result.
LONG = 4000

Item = TypeVar("Item")


def shorten(text: str, limit: int) -> str:
    return text if len(text) <= limit else f"{text[:limit]}… [{len(text) - limit} more characters]"


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Shown(BaseModel):
    """Reads the named fields of a service's result and ignores the rest."""

    model_config = ConfigDict(from_attributes=True, extra="ignore")


class PageInput(Input):
    limit: int = Field(default=PAGE, ge=1, le=MAX_PAGE)
    offset: int = Field(default=0, ge=0, description="Where to start. Use next_offset from the last result.")


class Page(Shown, Generic[Item]):
    items: list[Item]
    total: int | None = Field(default=None, description="How many there are in all, when that is known.")
    next_offset: int | None = Field(default=None, description="Send this as offset for the next page. Null at the end.")
    note: str | None = None
    # Where this page starts, for a list that can be read page by page.
    offset: int | None = Field(default=None, exclude=True)


class Period(Input):
    days: Literal[7, 30] = 7


# Dashboard

class ServingChannel(Shown):
    id: str
    name: str
    kind: ChannelKind
    version: int | None
    pinned: bool


class Day(Shown):
    day: date
    coverage: Literal["full", "partial", "unavailable"]
    conversations: int | None
    answered: int | None
    conversation: int | None = Field(description="Replies that were small talk or about the assistant.")
    no_answer: int | None
    up: int | None
    down: int | None


class DashboardView(Shown):
    days: int
    effective_from: datetime = Field(description="When the kept history begins. Later than asked when older history was deleted.")
    active_conversations: int
    # An agent sees only the names, and once added "completed" and "unanswered" up.
    questions: int = Field(validation_alias="completed", description="Every question that got a reply, unanswered ones included.")
    unanswered: int = Field(description="Of those, how many the knowledge did not answer.")
    up: int
    down: int
    daily: list[Day] = Field(description="Null means that the history of that day is not available, not zero.")
    serving: list[ServingChannel] = Field(description="Channels that are on, with the version each one answers from.")


class Amount(Shown):
    currency: str
    reported: Decimal | None
    estimated: Decimal | None

    @field_serializer("reported", "estimated")
    def fixed(self, value: Decimal | None) -> str | None:
        return None if value is None else format(value, "f")


class SpendLine(Shown):
    label: str
    attempts: int
    amounts: list[Amount]
    without_amount: int = Field(description="Paid calls whose cost is not known. The real total is higher.")


class SpendView(Shown):
    days: int
    tracking_since: datetime
    partial: bool = Field(description="True when these numbers are not complete.")
    gap: bool = Field(description="True when some calls were not recorded.")
    total: SpendLine
    operations: list[SpendLine]
    providers: list[SpendLine]
    models: list[SpendLine]
    channels: list[SpendLine]


# Conversations

class ConversationsInput(PageInput):
    channel_id: str | None = Field(default=None, min_length=1, max_length=64)
    not_helpful: bool = Field(default=False, description="Only conversations with an answer a visitor rated as not helpful.")


class ConversationLine(Shown):
    id: str
    title: str = Field(description="The visitor's first question.")
    channel_name: str | None
    channel_kind: ChannelKind
    last_activity_at: str
    exchange_count: int
    helpful_count: int
    unhelpful_count: int
    status: Literal["live", "ended"]


class ConversationInput(PageInput):
    conversation_id: str = Field(min_length=1, max_length=64)


class ConversationTurn(Shown):
    question: str
    answer: str
    status: AnswerStatus
    rating: Literal["up", "down"] | None
    version: int
    sources: list[str] = Field(description="Names or addresses of what the answer cites.")
    delivery_failed: bool
    created_at: str


class VisitorQuestionsInput(PageInput):
    status: AnswerStatus | None = Field(default=None, description="no_answer lists what the knowledge did not answer.")
    rating: Literal["up", "down"] | None = None


class VisitorQuestionLine(ConversationTurn):
    conversation_id: str
    channel_name: str | None


# Knowledge

class SourcesInput(PageInput):
    website_id: str | None = Field(default=None, min_length=1, max_length=64, description="List the pages of this website instead.")


class SourceLine(Shown):
    id: str
    kind: Literal["website", "document", "page"]
    name: str
    url: str | None = None
    status: str
    error: str | None = None
    passages: int | None = Field(default=None, description="Passages the search can find. Null for a whole website.")
    pages: int | None = None
    pages_ready: int | None = None
    created_at: str | None = None


class SearchInput(Input):
    query: str = Field(min_length=1, max_length=1000)


class PassageLine(Shown):
    name: str
    url: str | None
    page: int | None
    score: float | None
    text: str


class JobsInput(Input):
    limit: int = Field(default=PAGE, ge=1, le=MAX_PAGE)


class JobLine(Shown):
    id: str
    kind: str
    target_id: str
    name: str | None
    status: Literal["queued", "running", "completed", "failed"]
    completed: int
    total: int
    error: str | None
    created_at: str
    finished_at: str | None


# Assistant

class AssistantInput(Input):
    channel_id: str | None = Field(default=None, min_length=1, max_length=64, description="Read this channel in full.")
    version: int | None = Field(default=None, ge=1, description="Read this version in full.")


class DraftView(Shown):
    instructions: str
    chat_model: str
    top_k: int
    show_sources: bool
    history_retention_days: int


class VersionLine(Shown):
    number: int
    name: str
    note: str | None
    created_at: str
    passages: int
    chat_model: str
    top_k: int
    instructions: str
    knowledge: bool
    web_tools: list[str]
    connected_tools: list[str]
    in_use: bool


class ChannelLine(Shown):
    id: str
    name: str
    kind: ChannelKind
    enabled: bool
    status: ChannelStatus
    problem: str | None
    version: int | None = Field(description="The version it answers from now.")
    follows_latest: bool
    instructions: str = Field(description="Added to the version's instructions on this channel only.")
    last_activity_at: str | None


class AssistantView(Shown):
    draft: DraftView = Field(description="What the next version will use. Visitors do not see it.")
    versions: list[VersionLine]
    channels: list[ChannelLine]
    note: str | None = None


# Evaluations

class ReportLine(Shown):
    id: str
    target: str = Field(description="draft, or a version such as v2.")
    status: RunStatus
    created_at: str
    questions: int
    passed: int
    failed: int
    not_graded: int = Field(description="Questions whose test did not work. It says nothing about the assistant.")


class EvaluationsPage(Page[ReportLine]):
    questions: QuestionCounts = Field(description="An evaluation asks every approved question. A person approves them.")


class EvaluationInput(PageInput):
    evaluation_id: str = Field(min_length=1, max_length=64)


class ToolLine(Shown):
    tool: str
    mode: ToolMode = Field(description="real: it was sent. Anything else was practice, and nothing left AskBase.")
    worked: bool


class AnswerLine(Shown):
    question: str
    expects: Expects
    good_answer: str | None
    answer: str | None
    verdict: ResultVerdict
    summary: str = Field(description="What went wrong, or why it could not be graded.")
    gap: Gap | None = Field(description="The answer beside the good answer. made_up is a warning and does not fail it.")
    tool_problems: list[str] = Field(description="What was wrong with the tool that the question expects.")
    warnings: list[str]
    tools: list[ToolLine] = Field(description="The tools the assistant used, in order.")
    cause: Cause | None
    sources: list[str]


class EvaluationPage(Page[AnswerLine]):
    report: ReportLine


# Changes

class Changed(Shown):
    """What a change tool gives back. `target` names what was changed in the key's record and is not sent."""

    target: str = Field(exclude=True)


class WebsiteInput(Input):
    url: str = Field(min_length=1, max_length=2048)
    pages: int = Field(default=1, ge=1, le=100, description="1 adds this page only. More reads that many pages of the website, starting here.")


class DocumentInput(Input):
    name: str = Field(min_length=1, max_length=120, description="File name, such as delivery.md. Without .md or .txt it becomes a Markdown file.")
    text: str = Field(min_length=1, description="The whole document as plain text or Markdown, up to 2 MiB.")


class AddedSource(Changed):
    id: str
    kind: Literal["website", "document"]
    name: str
    already_existed: bool
    note: str = "Indexing runs in the background. list_sources shows ready when it can be found."


class InstructionsInput(Input):
    instructions: str = Field(max_length=MAX_INSTRUCTIONS, description="Replaces all of the present instructions. Empty removes them.")


class ChangedInstructions(Changed):
    instructions: str
    previous: str = Field(description="What they were. Send this to put them back.")


class TestQuestionInput(Input):
    question: QuestionText = Field(description="It must make sense without an earlier message.")
    good_answer: AnswerText | None = Field(default=None, description="What a good answer says. Without one a person has to write it.")
    not_covered: bool = Field(default=False, description="True when the assistant should say that it does not know this.")
    expected_tool: str | None = Field(default=None, min_length=1, max_length=200, description=(
        "The name of the tool a correct reply uses, as the Tools page shows it, such as Create a person."))
    expected_details: dict[str, DetailText] = Field(default_factory=dict, max_length=30, description=(
        "With expected_tool: the values it must send by parameter name, such as {\"email\": \"sara@example.com\"}. Others are not checked."))


class SuggestedQuestion(Changed):
    id: str
    status: Literal["pending"]
    note: str = "A person must approve it in AskBase under Evaluations, Questions, before an evaluation asks it."


class RunEvaluationInput(Input):
    target: str = Field(default="draft", pattern=r"^(draft|latest|v[1-9][0-9]{0,8})$", description="draft, latest or a version such as v2.")


class StartedEvaluation(Changed):
    evaluation_id: str
    note: str = "It runs in the background. get_evaluation shows its results."


class PublishInput(Input):
    name: str = Field(min_length=1, max_length=NAME_MAX, description="A new name that says what changed.")
    note: str | None = Field(default=None, max_length=NOTE_MAX)
    channel_ids: list[str] = Field(max_length=1000, description=(
        "The ids of all channels that are on and follow the latest version, from get_assistant. Their answers change at once. "
        "Send an empty list when there are none."))


class PublishedVersion(Changed):
    number: int
    name: str
    passages: int
    serving: list[ServingChannel] = Field(description="The channels that answer from this version now.")
    removed_versions: list[int] = Field(description="Older versions that were removed to make room.")


class ChannelInput(Input):
    channel_id: str = Field(min_length=1, max_length=64)
    enabled: bool | None = Field(default=None, strict=True, description="Switch the channel on or off.")
    version: int | Literal["latest"] | None = Field(default=None, description="Answer from this version number, or from latest as new ones are published.")
    instructions: str | None = Field(default=None, max_length=MAX_INSTRUCTIONS, description="Replaces the instructions of this channel only. Empty removes them.")

    @model_validator(mode="after")
    def one_change(self) -> Self:
        if sum(value is not None for value in (self.enabled, self.version, self.instructions)) != 1:
            raise ValueError("Send one of enabled, version or instructions. Make each change with its own call.")
        return self


class ChangedChannel(Changed):
    channel: ChannelLine
    previous: ChannelLine = Field(description="How it was. Send the old value to put it back.")


class RemoveInput(Input):
    source_id: str = Field(min_length=1, max_length=64, description="The id of a website or document from list_sources.")
    name: str = Field(min_length=1, max_length=2048, description="Its exact name from list_sources, to be sure it is the right one.")


class RemovedSource(Changed):
    id: str
    kind: Literal["website", "document"]
    name: str
    note: str = "It is gone from the Draft. Versions that were already published still answer from it."
