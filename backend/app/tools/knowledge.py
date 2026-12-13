"""A turn owns its authorized tools and evidence. Only the search text is model-controlled."""

import asyncio
import json
from dataclasses import dataclass, field
from time import perf_counter

from langchain_core.tools import tool
from pydantic import BaseModel, ConfigDict, Field

from app.agent_events.wire import Events
from app.core.errors import ServiceError
from app.repositories.vector_repository import Target
from app.schemas.rag import Citation, RetrievalTrace, RetrievedPassage
from app.schemas.settings import PipelineSettings
from app.services.model_service import ModelService
from app.services.release_service import ReleaseService

MAX_CALLS = 4
# A byte ceiling conservatively bounds tokens without downloading a tokenizer on first use.
MAX_EVIDENCE_BYTES = 8000


class Search(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=1000)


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
    calls: set[tuple[str, str]] = field(default_factory=set)
    ids: dict[str, int] = field(default_factory=dict)
    evidence: dict[str, Citation] = field(default_factory=dict)
    trace: RetrievalTrace = field(default_factory=lambda: RetrievalTrace(latency_ms=0, passages=[]))
    remaining: int = MAX_EVIDENCE_BYTES

    def reserve(self, name, argument):
        key = name, argument
        if len(self.calls) >= MAX_CALLS or key in self.calls or not self.remaining:
            raise BudgetExceeded()
        self.calls.add(key)
        return len(self.calls)

    def search(self, query: str):
        vectors = self.releases.vectors
        org, target, settings = self.org_id, self.target, self.pipeline
        if not vectors.has_documents(org, target):
            return []
        vector = self.models.embed(org, [query], settings.embedding_model, settings.provider)[0]
        if target.kind == "live":
            with self.releases.settings.publication_lock(org):
                if vectors.live_number(org) != self.release:
                    raise ServiceError(409, "The live release changed. Ask again.")
                return vectors.search(org, target, vector, settings.top_k, self.document_id)
        return vectors.search(org, target, vector, settings.top_k, self.document_id)

    def supply(self, hits: list[Citation], number: int) -> str:
        output = []
        for rank, hit in enumerate(hits, 1):
            key = hit.point_id or f"{hit.document_id}:{hit.chunk}"
            existing = self.evidence.get(key)
            if existing:
                passage = existing
            else:
                passage = hit.model_copy(update={"id": self.ids.setdefault(key, len(self.ids) + 1)})

            def encode(text):
                return json.dumps(
                    {"id": passage.id, "source": passage.source_title or passage.filename, "text": text},
                    ensure_ascii=False,
                )

            item = encode(passage.text)
            # A single long or multilingual chunk must not consume the turn without providing evidence.
            if not existing and not self.evidence and len(item.encode()) + 2 > self.remaining:
                low, high = 0, len(passage.text)
                while low < high:
                    mid = (low + high + 1) // 2
                    if len(encode(passage.text[:mid]).encode()) + 2 <= self.remaining:
                        low = mid
                    else:
                        high = mid - 1
                if low:
                    passage = passage.model_copy(update={"text": passage.text[:low], "truncated": True})
                    item = encode(passage.text)
            size = len(item.encode()) + 2
            sent = size <= self.remaining
            if sent:
                self.remaining -= size
                self.evidence[key] = passage
                output.append(item)
            self.trace.passages.append(
                RetrievedPassage(**passage.model_dump(), search=number, rank=rank, sent_to_model=sent)
            )
        return "[" + ",".join(output) + "]"


def knowledge_tool(turn: Turn):
    @tool(args_schema=Search)
    async def retrieve_knowledge(query: str) -> str:
        """Find passages in the authorized knowledge base using a focused, standalone query."""
        number = turn.reserve("retrieve_knowledge", " ".join(query.casefold().split()))
        started = perf_counter()
        hits = await asyncio.to_thread(turn.search, query)
        turn.trace.latency_ms += round((perf_counter() - started) * 1000, 1)
        return turn.supply(hits, number)

    return retrieve_knowledge
