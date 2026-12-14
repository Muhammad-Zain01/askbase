"""Server-bound state and the shared evidence contract for one agent turn."""

import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from pydantic import BaseModel

from app.agent_events.wire import Events
from app.repositories.vector_repository import Target
from app.schemas.rag import Citation, EvidenceKind, RetrievalTrace, RetrievedPassage
from app.schemas.settings import PipelineSettings
from app.services.model_service import ModelService
from app.services.release_service import ReleaseService

MAX_CALLS = 4
# A byte ceiling conservatively bounds tokens without downloading a tokenizer on first use.
MAX_EVIDENCE_BYTES = 8000


@dataclass(frozen=True, kw_only=True)
class Operation:
    """An adapter binds its own trusted configuration. Only schema fields come from the model."""

    operation_id: str
    name: str
    description: str
    schema: type[BaseModel]
    kind: EvidenceKind
    execute: Callable[[BaseModel], Awaitable[list[Citation]]]
    identity: Callable[[BaseModel], str]
    check_access: Callable[[], None] | None = None
    connection_id: str | None = None
    provider: str | None = None
    budgets: tuple[str, ...] = ()
    label: str | None = None


@dataclass
class ToolGroup:
    operations: list[Operation]
    limits: dict[str, int] = field(default_factory=dict)
    instructions: str = ""
    context: list[dict[str, str]] = field(default_factory=list)


class BudgetExceeded(Exception):
    pass


@dataclass
class Turn:
    org_id: str
    target: Target
    pipeline: PipelineSettings
    release: int | None
    document_id: str | None
    models: ModelService
    releases: ReleaseService
    events: Events | None = None
    evaluation: bool = False
    user_id: str | None = None
    evidence_limit: int = MAX_EVIDENCE_BYTES
    web_urls: dict[str, None] = field(default_factory=dict)
    ids: dict[tuple[str, str], int] = field(default_factory=dict)
    evidence: dict[tuple[str, str], Citation] = field(default_factory=dict)
    trace: RetrievalTrace = field(default_factory=lambda: RetrievalTrace(latency_ms=0, passages=[]))
    remaining: int = MAX_EVIDENCE_BYTES

    @property
    def workspace_draft(self) -> bool:
        return bool(
            self.user_id
            and self.target.kind == "draft"
            and not self.evaluation
            and not (self.events and self.events.public)
        )

    def supply(self, operation: Operation, hits: list[Citation], number: int) -> str:
        output = []
        allowance = min(self.remaining, self.evidence_limit)
        for rank, hit in enumerate(hits, 1):
            key = (operation.operation_id, hit.point_id or f"{hit.document_id}:{hit.chunk}")
            existing = self.evidence.get(key)
            if existing:
                passage = existing
            else:
                passage = hit.model_copy(update={"id": self.ids.setdefault(key, len(self.ids) + 1)})

            def encode(text, passage=passage):
                item = {"id": passage.id, "source": passage.source_title or passage.filename, "text": text}
                if passage.kind == "web":
                    item["url"] = passage.source_url
                return json.dumps(item, ensure_ascii=False)

            item = encode(passage.text)
            # Share space among web results so a long first page cannot hide the rest of a crawl.
            limit = allowance // (len(hits) - rank + 1) if passage.kind != "indexed" else allowance
            if not existing and (passage.kind != "indexed" or not output) and len(item.encode()) + 2 > limit:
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
            sent = size <= allowance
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
        return "[" + ",".join(output) + "]"
