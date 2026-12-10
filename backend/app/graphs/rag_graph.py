from collections.abc import Callable
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph

from app.repositories.vector_repository import Target
from app.schemas.rag import ChatRequest, ChatResponse, Citation
from app.schemas.settings import PipelineSettings


class RagState(TypedDict, total=False):
    org_id: str
    target: Target
    pipeline: PipelineSettings
    request: ChatRequest
    citations: list[Citation]
    response: ChatResponse
    document_id: str | None
    trace: dict
    retrieval_latency_ms: float
    sent_passage_ids: set[int]


def build_rag_graph(
    retrieve: Callable[[RagState], RagState],
    generate: Callable[[RagState], RagState],
) -> CompiledStateGraph:
    graph = StateGraph(RagState)
    graph.add_node("retrieve", retrieve)
    graph.add_node("generate", generate)
    graph.add_edge(START, "retrieve")
    graph.add_edge("retrieve", "generate")
    graph.add_edge("generate", END)
    return graph.compile()
