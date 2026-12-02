from time import perf_counter

from app.core.errors import ServiceError
from app.graphs.rag_graph import RagState, build_rag_graph
from app.repositories.vector_repository import VectorRepository
from app.schemas.rag import ChatRequest, ChatResponse, Citation, ModelAnswer, RetrievalTrace, RetrievedPassage
from app.services.model_service import ModelService

NO_ANSWER = "I couldn't find enough information in the uploaded documents to answer."


class RagService:
    def __init__(self, models: ModelService, vectors: VectorRepository):
        self.models = models
        self.vectors = vectors
        self.graph = build_rag_graph(self.retrieve, self.generate)

    def chat(self, request: ChatRequest) -> ChatResponse:
        state = self.graph.invoke({"request": request})
        retrieval = RetrievalTrace(
            latency_ms=state["retrieval_latency_ms"],
            passages=[RetrievedPassage(**passage.model_dump(), rank=rank,
                                      sent_to_model=passage.id in state["sent_passage_ids"])
                      for rank, passage in enumerate(state["citations"], start=1)],
        )
        return state["response"].model_copy(update={"retrieval": retrieval})

    def retrieve(self, state: RagState) -> RagState:
        started = perf_counter()
        if not self.vectors.has_documents():
            return {"citations": [], "retrieval_latency_ms": round((perf_counter() - started) * 1000, 1)}
        request = state["request"]
        previous = next(
            (message.content for message in reversed(request.history) if message.role == "user"), ""
        )
        query = f"{previous[:1000]}\n{request.question}".strip()
        vector = self.models.embed([query])[0]
        citations = self.vectors.search(vector, state["document_id"]) if state.get("document_id") else self.vectors.search(vector)
        return {"citations": citations, "retrieval_latency_ms": round((perf_counter() - started) * 1000, 1)}

    def generate(self, state: RagState) -> RagState:
        options = {"model_override": state.get("model_override"), "trace": state["trace"]} if "trace" in state else {}
        context = state["citations"]
        output = self.models.answer(state["request"], context, **options)
        if "trace" in state:
            state["trace"]["kind"] = output.kind
        return {"response": self.answer_response(output, context),
                "sent_passage_ids": {passage.id for passage in context}}

    @staticmethod
    def answer_response(output: ModelAnswer, context: list[Citation]) -> ChatResponse:
        if output.kind == "conversation" and output.answer.strip() and not output.citation_ids:
            return ChatResponse(answer=output.answer)
        if output.kind == "insufficient_information":
            return ChatResponse(answer=NO_ANSWER)
        if not output.answer.strip() or not output.citation_ids:
            return ChatResponse(answer=NO_ANSWER)
        by_id = {citation.id: citation for citation in context}
        if any(citation_id not in by_id for citation_id in output.citation_ids):
            raise ServiceError(502, "The answer cited an unknown passage. Try again.")
        return ChatResponse(
            answer=output.answer,
            citations=[by_id[citation_id] for citation_id in dict.fromkeys(output.citation_ids)],
        )

    def evaluate(self, question, model, document_id=None):
        started = perf_counter()
        trace = {}
        state = self.graph.invoke({"request": ChatRequest(question=question), "trace": trace,
                                   "model_override": model, "document_id": document_id})
        return {**trace, "answer": state["response"].answer,
                "citations": [c.model_dump() for c in state["response"].citations],
                "retrieved_contexts": [c.model_dump() for c in state["citations"]],
                "latency_ms": round((perf_counter() - started) * 1000)}
