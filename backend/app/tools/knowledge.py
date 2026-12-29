"""The model can search the authorized index when retrieval is enabled."""

import asyncio

from pydantic import BaseModel, ConfigDict, Field

from app.tools.runtime import Operation, Turn

DESCRIPTION = "Find passages in the authorized knowledge base using a focused, standalone query."


class Search(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=1000)


def search(turn: Turn, query: str):
    turn.searched = True
    call = turn.testing.use("knowledge", "Knowledge", {"query": query})[0] if turn.testing else None
    found = turn.retrieval.search(turn.org_id, turn.target, turn.pipeline, query, turn.pipeline.top_k)
    if call:
        call.ok = True
    return found


def knowledge_operation(turn: Turn) -> Operation:
    async def execute(args: Search):
        return await asyncio.to_thread(search, turn, args.query)

    return Operation(
        operation_id="knowledge.retrieve",
        name="retrieve_knowledge",
        description=DESCRIPTION,
        schema=Search,
        kind="indexed",
        identity=lambda args: " ".join(args.query.casefold().split()),
        execute=execute,
    )
