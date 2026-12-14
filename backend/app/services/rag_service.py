import asyncio
import re
from time import perf_counter

from langchain.agents import create_agent
from langchain.agents.middleware.model_call_limit import (
    ModelCallLimitExceededError,
    ModelCallLimitMiddleware,
)
from langchain_core.messages import AIMessage
from openai import APIStatusError
from pydantic import ValidationError

from app.core.errors import ServiceError
from app.repositories.vector_repository import Target, VectorRepository
from app.schemas.rag import ChatRequest, ChatResponse, Citation, ModelAnswer
from app.schemas.settings import PipelineSettings
from app.services.model_service import ANSWER_PROMPT, ModelService
from app.services.tool_service import ToolService
from app.tools.registry import ToolRegistry
from app.tools.runtime import MAX_CALLS, BudgetExceeded, Turn

NO_ANSWER = "I couldn't find enough information in the available sources to answer."


class RagService:
    def __init__(self, models: ModelService, vectors: VectorRepository, pipelines):
        self.tools = ToolService(models.providers, models.settings.redis_url)
        self.models = models
        self.vectors = vectors
        self.pipelines = pipelines

    async def run(self, request: ChatRequest, turn: Turn):
        if turn.events:
            turn.events.attach()
        system = ANSWER_PROMPT
        if turn.pipeline.instructions:
            system += "\n\nInstructions from the owner of this assistant:\n" + turn.pipeline.instructions
        registry = ToolRegistry(turn, self.tools, request.question)
        model = self.models.chat_model(turn.org_id, turn.pipeline)
        middleware = [
            ModelCallLimitMiddleware(run_limit=MAX_CALLS + 1, exit_behavior="error"),
            registry.batch_guard(),
        ]
        if turn.events:
            middleware.append(turn.events.observer())
        agent = create_agent(
            model, tools=registry.tools(), system_prompt=system + registry.prompt(), middleware=middleware
        )
        messages = [m.model_dump() for m in request.history]
        messages.extend(registry.context)
        messages.append({"role": "user", "content": request.question})
        try:
            async with model.root_async_client, asyncio.timeout(60):
                result = await agent.ainvoke({"messages": messages})
            replies = [m for m in result["messages"][len(messages) :] if isinstance(m, AIMessage)]
            if not replies:
                raise ServiceError(502, "The model returned an invalid tool call.")
            output = ModelAnswer.model_validate_json(replies[-1].text)
        except (BudgetExceeded, ModelCallLimitExceededError):
            return ChatResponse(answer=NO_ANSWER, status="no_answer"), None
        except TimeoutError as exc:
            raise ServiceError(504, "The assistant timed out. Try again.") from exc
        except APIStatusError as exc:
            if exc.status_code in (400, 404):
                raise ServiceError(502, "Choose an available model supporting tools and JSON responses.") from exc
            raise
        except (ValidationError, TypeError) as exc:
            raise ServiceError(502, "The model returned an invalid answer.") from exc
        usage = {
            key: sum((m.usage_metadata or {}).get(key, 0) for m in replies)
            for key in ("input_tokens", "output_tokens", "total_tokens")
        }
        return self.answer_response(output, list(turn.evidence.values())), usage

    def chat(
        self,
        org_id: str,
        request: ChatRequest,
        target: Target,
        *,
        release=None,
        events=None,
        previous_urls=(),
        user_id=None,
    ) -> ChatResponse:
        if target.kind == "live" and release is None:
            release = self.pipelines.resolve(org_id, target).release
        pipeline = self.pipelines.pipeline(org_id, Target.of_release(release) if release else target)
        turn = Turn(org_id, target, pipeline, release, None, self.models, self.pipelines, events, user_id=user_id)
        turn.web_urls.update(dict.fromkeys(previous_urls))
        response, _ = asyncio.run(self.run(request, turn))
        return response.model_copy(update={"retrieval": turn.trace})

    @staticmethod
    def answer_response(output: ModelAnswer, context: list[Citation]) -> ChatResponse:
        markers = {int(n) for n in re.findall(r"\[(\d{1,8})\](?![\[(])", output.answer)}
        if output.kind == "conversation" and output.answer.strip() and not output.citation_ids and not markers:
            return ChatResponse(answer=output.answer, status="conversation")
        if output.kind != "answer" or not output.answer.strip() or not output.citation_ids:
            return ChatResponse(answer=NO_ANSWER, status="no_answer")
        by_id = {citation.id: citation for citation in context}
        if markers != set(output.citation_ids) or not markers.issubset(by_id):
            raise ServiceError(502, "The answer cited an unknown passage. Try again.")
        return ChatResponse(
            answer=output.answer, citations=[by_id[i] for i in dict.fromkeys(output.citation_ids)]
        )

    def evaluate(self, org_id, target, question, settings, document_id=None):
        started = perf_counter()
        pipeline = PipelineSettings.model_validate(settings)
        turn = Turn(
            org_id, target, pipeline, target.release, document_id, self.models, self.pipelines, evaluation=True
        )
        response, usage = asyncio.run(self.run(ChatRequest(question=question), turn))
        return {
            "kind": {
                "no_answer": "insufficient_information",
                "answered": "answer",
                "conversation": "conversation",
            }[response.status],
            "model": pipeline.chat_model,
            "requested_model": pipeline.chat_model,
            "fallback": False,
            "usage": usage,
            "answer": response.answer,
            "citations": [c.model_dump() for c in response.citations],
            "retrieved_contexts": [c.model_dump() for c in turn.evidence.values()],
            "latency_ms": round((perf_counter() - started) * 1000),
        }
