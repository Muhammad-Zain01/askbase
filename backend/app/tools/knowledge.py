"""Indexed knowledge is available in every chat and evaluation context."""

import asyncio

from pydantic import BaseModel, ConfigDict, Field

from app.core.errors import ServiceError
from app.tools.runtime import Operation, Turn


class Search(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=1000)


def search(turn: Turn, query: str):
    vectors = turn.releases.vectors
    org, target, settings = turn.org_id, turn.target, turn.pipeline
    if not vectors.has_documents(org, target):
        return []
    vector = turn.models.embed(org, [query], settings.embedding_model, settings.provider)[0]
    if target.kind == "live":
        with turn.releases.settings.publication_lock(org):
            if vectors.live_number(org) != turn.release:
                raise ServiceError(409, "The live release changed. Ask again.")
            return vectors.search(org, target, vector, settings.top_k, turn.document_id)
    return vectors.search(org, target, vector, settings.top_k, turn.document_id)


def knowledge_operation(turn: Turn) -> Operation:
    async def execute(args: Search):
        return await asyncio.to_thread(search, turn, args.query)

    return Operation(
        operation_id="knowledge.retrieve",
        name="retrieve_knowledge",
        description="Find passages in the authorized knowledge base using a focused, standalone query.",
        schema=Search,
        kind="indexed",
        identity=lambda args: " ".join(args.query.casefold().split()),
        execute=execute,
    )
