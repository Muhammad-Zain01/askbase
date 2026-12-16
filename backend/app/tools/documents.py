"""Draft chat tools that search and read the team's documents where they live, without importing them."""
import asyncio
from math import log

from langchain_core.tools import ToolException
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pydantic import BaseModel, ConfigDict, Field

from app.core.sparse_text import encode_passage, encode_query
from app.repositories.base import utc_now
from app.schemas.rag import Citation
from app.tools.document_sources import SOURCES, Found
from app.tools.runtime import Operation, ToolGroup, Turn

CALLS_PER_TURN = 3
PASSAGE_SIZE, PASSAGE_OVERLAP = 1000, 100
MAX_PASSAGES = 6


class FindDocuments(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=200, description="A few words from the document's title or subject.")


class ReadDocument(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    result: int = Field(ge=1, strict=True, description="The id of a document found by the search tool in this turn.")
    topic: str = Field(min_length=1, max_length=300, description="What to look for in the document.")


def relevant_passages(text: str, topic: str) -> list[str]:
    """The whole document when it is short, otherwise the passages sharing the rarest words with the topic."""
    passages = RecursiveCharacterTextSplitter(chunk_size=PASSAGE_SIZE, chunk_overlap=PASSAGE_OVERLAP).split_text(text)
    if len(passages) <= MAX_PASSAGES:
        return passages
    weights = [encode_passage(passage) for passage in passages]
    rarity = {term: log(1 + len(passages) / (1 + sum(term in item for item in weights))) for term in encode_query(topic)}
    scores = [sum(item.get(term, 0) * value for term, value in rarity.items()) for item in weights]
    best = sorted(range(len(passages)), key=lambda index: (-scores[index], index))[:MAX_PASSAGES]
    return [passages[index] for index in best]


def citation(point_id: str, document: Found, text: str, chunk: int = 1) -> Citation:
    return Citation(id=1, kind="tool", point_id=point_id, filename=document.title, source_title=document.title,
                    source_url=document.url, page=None, chunk=chunk, text=text, chunk_size=len(text),
                    chunk_overlap=0, score=None, fetched_at=utc_now())


def source_operations(turn: Turn, documents, provider: str, tested_at: str) -> list[Operation]:
    name = SOURCES[provider].name
    slug = provider.removeprefix("google_")
    found: dict[str, Found] = {}

    def check_access():
        documents.check(turn.org_id, provider, tested_at)

    def resolve(args: ReadDocument) -> Found:
        # The model picks a result by number. It never supplies a document ID, so it cannot open anything else.
        for item in turn.evidence.values():
            if item.id == args.result and item.point_id in found:
                return found[item.point_id]
        raise ToolException(f"Use search_{slug} first, then the id of one of its results.")

    async def search(args: FindDocuments):
        rows = await asyncio.to_thread(documents.search, turn.org_id, provider, tested_at, args.query)
        found.update((f"{provider}:{row.id}", row) for row in rows)
        return [citation(f"{provider}:{row.id}", row, f"{row.label}, last changed {row.modified or 'unknown'}. "
                                                      "Open it to read its content.") for row in rows]

    async def read(args: ReadDocument):
        document = resolve(args)
        text = await asyncio.to_thread(documents.read, turn.org_id, provider, tested_at, document)
        return [citation(f"{provider}:{document.id}:{number}", document, passage, number)
                for number, passage in enumerate(relevant_passages(text, args.topic), start=1)]

    shared = dict(kind="tool", connection_id=provider, provider=name, budgets=("documents",), check_access=check_access)
    matches = "page title" if provider == "notion" else "file name or content"
    return [
        Operation(operation_id=f"documents.{provider}.search", name=f"search_{slug}", label="Search documents",
                  schema=FindDocuments, execute=search, identity=lambda args: args.query.casefold(),
                  description=f"Find team documents in {name} by {matches}.", **shared),
        Operation(operation_id=f"documents.{provider}.read", name=f"read_{slug}", label="Read document",
                  schema=ReadDocument, execute=read, identity=lambda args: (resolve(args).id, args.topic.casefold()),
                  description=f"Read a document found with search_{slug}. Search results alone do not hold the answer.",
                  **shared),
    ]


def document_group(turn: Turn, service, question: str) -> ToolGroup:
    operations = [operation for provider, tested_at in service.documents.active(turn.org_id).items()
                  for operation in source_operations(turn, service.documents, provider, tested_at)]
    if not operations:
        return ToolGroup([])
    return ToolGroup(operations, limits={"documents": CALLS_PER_TURN}, instructions=(
        "Use the team document tools when the user names that service, or asks about internal documents that indexed "
        "knowledge does not cover. Never copy text from team documents into a web tool."))
