"""Indexed knowledge is available in every chat and evaluation context."""

import asyncio

from pydantic import BaseModel, ConfigDict, Field

from app.tools.runtime import Operation, Turn


class Search(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=1000)


def search(turn: Turn, query: str):
    return turn.retrieval.search(turn, query)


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
