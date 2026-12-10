from time import perf_counter

from app.core.errors import ServiceError
from app.graphs.rag_graph import RagState, build_rag_graph
from app.repositories.vector_repository import Target, VectorRepository
from app.schemas.rag import ChatRequest, ChatResponse, Citation, ModelAnswer, RetrievalTrace, RetrievedPassage
from app.services.model_service import ModelService

NO_ANSWER = "I couldn't find enough information in the uploaded documents to answer."


class RagService:
    def __init__(self, models: ModelService, vectors: VectorRepository, pipelines):
        self.models = models
        self.vectors = vectors
        # Resolves the settings a target answers with: the organization's now for the draft, a snapshot for a release.
        self.pipelines = pipelines
        self.graph = build_rag_graph(self.retrieve, self.generate)

    def chat(self, org_id: str, request: ChatRequest, target: Target) -> ChatResponse:
        state = self.graph.invoke({"org_id": org_id, "target": target, "request": request,
                                   "pipeline": self.pipelines.pipeline(org_id, target)})
        retrieval = RetrievalTrace(
            latency_ms=state["retrieval_latency_ms"],
            passages=[RetrievedPassage(**passage.model_dump(), rank=rank,
                                      sent_to_model=passage.id in state["sent_passage_ids"])
                      for rank, passage in enumerate(state["citations"], start=1)],
        )
        return state["response"].model_copy(update={"retrieval": retrieval})

    def retrieve(self, state: RagState) -> RagState:
        started = perf_counter()
        org_id, target, pipeline = state["org_id"], state["target"], state["pipeline"]
        if not self.vectors.has_documents(org_id, target):
            return {"citations": [], "retrieval_latency_ms": round((perf_counter() - started) * 1000, 1)}
        request = state["request"]
        previous = next(
            (message.content for message in reversed(request.history) if message.role == "user"), ""
        )
        query = f"{previous[:1000]}\n{request.question}".strip()
        vector = self.models.embed(org_id, [query], pipeline.embedding_model, pipeline.provider)[0]
        citations = self.vectors.search(org_id, target, vector, pipeline.top_k, state.get("document_id"))
        return {"citations": citations, "retrieval_latency_ms": round((perf_counter() - started) * 1000, 1)}

    def generate(self, state: RagState) -> RagState:
        options = {"trace": state["trace"]} if "trace" in state else {}
        context = state["citations"]
        pipeline = state["pipeline"]
        output = self.models.answer(state["org_id"], state["request"], context, model=pipeline.chat_model, provider=pipeline.provider,
                                    instructions=pipeline.instructions, **options)
        if "trace" in state:
            state["trace"]["kind"] = output.kind
        return {"response": self.answer_response(output, context),
                "sent_passage_ids": {passage.id for passage in context}}

    @staticmethod
    def answer_response(output: ModelAnswer, context: list[Citation]) -> ChatResponse:
        if output.kind == "conversation" and output.answer.strip() and not output.citation_ids:
            return ChatResponse(answer=output.answer, status="conversation")
        if output.kind == "insufficient_information":
            return ChatResponse(answer=NO_ANSWER, status="no_answer")
        if not output.answer.strip() or not output.citation_ids:
            return ChatResponse(answer=NO_ANSWER, status="no_answer")
        by_id = {citation.id: citation for citation in context}
        if any(citation_id not in by_id for citation_id in output.citation_ids):
            raise ServiceError(502, "The answer cited an unknown passage. Try again.")
        return ChatResponse(
            answer=output.answer,
            citations=[by_id[citation_id] for citation_id in dict.fromkeys(output.citation_ids)],
        )

    def evaluate(self, org_id, target, question, model, document_id=None):
        started = perf_counter()
        trace = {}
        pipeline = self.pipelines.pipeline(org_id, target).model_copy(update={"chat_model": model})
        state = self.graph.invoke({"org_id": org_id, "target": target, "pipeline": pipeline,
                                   "request": ChatRequest(question=question), "trace": trace,
                                   "document_id": document_id})
        return {**trace, "answer": state["response"].answer,
                "citations": [c.model_dump() for c in state["response"].citations],
                "retrieved_contexts": [c.model_dump() for c in state["citations"]],
                "latency_ms": round((perf_counter() - started) * 1000)}
