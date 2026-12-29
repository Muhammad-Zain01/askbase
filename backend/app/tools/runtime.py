"""Server-bound state and the shared evidence contract for one agent turn."""

import json
from collections.abc import Awaitable, Callable, Hashable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from pydantic import BaseModel

from app.agent_events.wire import Events
from app.core.errors import TURN_SECONDS
from app.core.target import Target
from app.schemas.rag import Citation, EvidenceKind, FormField, PendingDelete, Person, RetrievalTrace, RetrievedPassage
from app.schemas.settings import PipelineSettings
from app.schemas.web import MAX_CALLS
from app.services.retrieval_service import RetrievalService
from app.tools.practice import ToolTest

# A byte ceiling conservatively bounds tokens without downloading a tokenizer on first use.
MAX_EVIDENCE_BYTES = 8000
# What one call may return to help the model use a tool. It is not evidence and cannot be cited.
MAX_GUIDANCE_BYTES = 4000


@dataclass(frozen=True, kw_only=True)
class Operation:
    """An adapter binds its own trusted configuration. Only schema fields come from the model."""

    operation_id: str
    name: str
    description: str
    schema: type[BaseModel]
    kind: EvidenceKind
    execute: Callable[[BaseModel], Awaitable[list[Citation] | str]]
    identity: Callable[[BaseModel], Hashable]
    check_access: Callable[[], None] | None = None
    connection_id: str | None = None
    provider: str | None = None
    budgets: tuple[str, ...] = ()
    label: str | None = None
    complete_rows: bool = False
    # The fields a web chat can show when the user has not given this tool's values.
    form: list[FormField] | None = None
    # The result is text that helps the model use another tool, never a source.
    guidance: bool = False
    # The reviewed tool this operation belongs to, when one switch covers several operations.
    switch: str | None = None


@dataclass
class ToolGroup:
    operations: list[Operation]
    limits: dict[str, int] = field(default_factory=dict)
    instructions: str = ""
    context: list[dict[str, str]] = field(default_factory=list)
    # Tool calls one answer may make while this group is bound. A tool with several steps needs more.
    max_calls: int = MAX_CALLS
    # The group reaches public data, so the prompt does not say that web access is off.
    outside: bool = False


class BudgetExceeded(Exception):
    pass


class Supplied(BaseModel):
    """What one finished call gave the turn. It is saved beside the call's result, where the model never sees it, so an
    answer continued after a crash still knows its sources."""

    evidence: list[tuple[str, str, Citation]] = []
    ids: list[tuple[str, str, int]] = []
    passages: list[RetrievedPassage] = []
    size: int = 0
    latency_ms: float = 0
    # The call as history records it, and its place among the turn's calls.
    step: dict | None = None
    number: int = 0


@dataclass
class Turn:
    org_id: str
    target: Target
    pipeline: PipelineSettings
    version: int | None
    retrieval: RetrievalService
    events: Events | None = None
    # Which tools of an evaluation really run, and what the agent tried. Empty in every other turn.
    testing: ToolTest | None = None
    user_id: str | None = None
    # The usage channel of a visitor turn. It picks the server's formatting line for that channel's prompt.
    channel: str | None = None
    # The channel a visitor turn came through. Every tool call checks that it still exists and is on.
    channel_id: str | None = None
    # The received message a push channel answers. A crash can make a worker answer it again, so its changes are recorded.
    delivery_id: str | None = None
    # The channel's own instructions, appended after the version's. They never replace them.
    channel_instructions: str = ""
    # Whether visitors may see the sources. Off, a channel's prompt asks for no source list under the reply.
    show_sources: bool = True
    # How long the whole turn may take. A phone call allows less than a chat.
    seconds: float = TURN_SECONDS
    # Who wrote the message, when the channel knows. A tool may use these details as if the message stated them.
    person: Person | None = None
    # What the user wrote earlier in this conversation, and earlier replies that may repeat private information.
    said: tuple[str, ...] = ()
    private_replies: tuple[str, ...] = ()
    # The signed-in browser chat can show a card with a Delete button. Nothing else can confirm a delete.
    can_confirm: bool = False
    confirmation: PendingDelete | None = None
    evidence_limit: int = MAX_EVIDENCE_BYTES
    # Whether the indexed knowledge was searched, with or without a result. An evaluation report uses it.
    searched: bool = False
    # A request that changes data left this turn, so the turn may not end as a plain failure or "no answer".
    write_sent: bool = False
    writes_unknown: int = 0  # sent, and not answered with success
    web_urls: dict[str, None] = field(default_factory=dict)
    ids: dict[tuple[str, str], int] = field(default_factory=dict)
    evidence: dict[tuple[str, str], Citation] = field(default_factory=dict)
    trace: RetrievalTrace = field(default_factory=lambda: RetrievalTrace(latency_ms=0, passages=[]))
    remaining: int = MAX_EVIDENCE_BYTES

    # The date the model is told. A check that must give the same result tomorrow uses a fixed one.
    today: date = field(default_factory=lambda: datetime.now(UTC).date())

    @property
    def evaluation(self) -> bool:
        return self.testing is not None

    @property
    def workspace_draft(self) -> bool:
        return bool(
            self.user_id
            and self.target.kind == "draft"
            and not self.evaluation
            and not (self.events and self.events.public)
        )

    def supply(self, operation: Operation, hits: list[Citation], number: int) -> tuple[str, Supplied]:
        """The evidence the model reads, and the record of it that `restore` takes back."""
        output = []
        known, given, start, room = len(self.ids), len(self.evidence), len(self.trace.passages), self.remaining
        allowance = min(self.remaining, self.evidence_limit)
        for rank, hit in enumerate(hits, 1):
            key = (operation.operation_id, hit.point_id or f"{hit.document_id}:{hit.chunk}")
            existing = self.evidence.get(key)
            if existing:
                passage = existing
            else:
                passage = hit.model_copy(update={"id": self.ids.setdefault(key, len(self.ids) + 1)})

            def encode(text, passage=passage):
                item = {"id": passage.id, "source": passage.title, "text": text}
                if passage.kind == "web":
                    item["url"] = passage.source_url
                return json.dumps(item, ensure_ascii=False)

            item = encode(passage.text)
            # Budget UTF-8 bytes for every rank, including long multilingual passages.
            limit = allowance // (len(hits) - rank + 1)
            if not existing and not operation.complete_rows and len(item.encode()) + 2 > limit:
                low, high = 0, len(passage.text)
                while low < high:
                    mid = (low + high + 1) // 2
                    if len(encode(passage.text[:mid]).encode()) + 2 <= limit:
                        low = mid
                    else:
                        high = mid - 1
                if low:
                    passage = passage.model_copy(update={"text": passage.text[:low], "truncated": True})
                    item = encode(passage.text)
            size = len(item.encode()) + 2
            sent = existing is None and size <= limit
            if sent:
                allowance -= size
                self.remaining -= size
                self.evidence[key] = passage
                output.append(item)
                if passage.kind == "web" and passage.source_url:
                    self.web_urls[passage.source_url] = None
            if not sent and passage.kind == "tool":
                # A connector's unsent fields must never surface in the inspector.
                continue
            self.trace.passages.append(
                RetrievedPassage(**passage.model_dump(), search=number, rank=rank, sent_to_model=sent)
            )
        return "[" + ",".join(output) + "]", Supplied(
            evidence=[(*key, passage) for key, passage in list(self.evidence.items())[given:]],
            ids=[(*key, identifier) for key, identifier in list(self.ids.items())[known:]],
            passages=self.trace.passages[start:], size=room - self.remaining)

    def restore(self, supplied: Supplied) -> None:
        self.ids.update({(operation, point): identifier for operation, point, identifier in supplied.ids})
        self.evidence.update({(operation, point): passage for operation, point, passage in supplied.evidence})
        self.web_urls.update({p.source_url: None for _, _, p in supplied.evidence if p.kind == "web" and p.source_url})
        self.trace.passages.extend(supplied.passages)
        self.trace.latency_ms += supplied.latency_ms
        self.remaining -= supplied.size
