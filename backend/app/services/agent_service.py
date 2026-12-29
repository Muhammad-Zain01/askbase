import asyncio
import hashlib
import json
import logging
import re
from datetime import date
from functools import partial
from typing import Literal

from langchain.agents import create_agent
from langchain.agents.middleware.model_call_limit import (
    ModelCallLimitExceededError,
    ModelCallLimitMiddleware,
)
from langchain_core.messages import AIMessage
from openai import APIStatusError
from pydantic import ValidationError

from app.core.errors import TIMEOUT, TURN_SECONDS, ServiceError
from app.core.target import Target
from app.services.retrieval_service import RetrievalService
from app.repositories.checkpoint_repository import CheckpointRepository
from app.schemas.evaluation import TestedAnswer
from app.schemas.rag import ChatRequest, ChatResponse, Citation, ModelAnswer, Person
from app.schemas.settings import PipelineSettings
from app.services.answer_tracing import UNTRACED, AnswerTracing, Trace
from app.services.usage_service import UsageRecorder
from app.tools.prompts import (
    ANSWER_PROMPT,
    FORM_INSTRUCTION,
    KNOWLEDGE_INSTRUCTION,
    SENDER_DETAILS,
    channel_formatting,
)
from app.services.model_service import ModelService
from app.services.tool_service import ToolService
from app.tools.policy import setting_key
from app.tools.practice import ToolTest
from app.tools.registry import ToolRegistry
from app.tools.runtime import MAX_CALLS, MAX_EVIDENCE_BYTES, BudgetExceeded, Turn

logger = logging.getLogger(__name__)

NO_ANSWER = "I couldn't find enough information in the available sources to answer."
CHANGE_UNCONFIRMED = "The change may already have been made. Check the service before you try again."


def digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


class AgentService:
    def __init__(self, models: ModelService, retrieval: RetrievalService, tools: ToolService, usage: UsageRecorder,
                 checkpoints: CheckpointRepository, tracing: AnswerTracing):
        self.usage = usage
        self.tracing = tracing
        self.checkpoints = checkpoints
        self.tools = tools
        self.models = models
        self.retrieval = retrieval
        self.versions = retrieval.versions

    @staticmethod
    def system_prompt(registry):
        prompt = ANSWER_PROMPT.format(
            max_calls=registry.max_calls,
            knowledge=KNOWLEDGE_INSTRUCTION if "retrieve_knowledge" in registry.operations else "")
        if registry.turn.pipeline.instructions:
            prompt += "\n\nInstructions from the owner of this assistant:\n" + registry.turn.pipeline.instructions
        if registry.turn.channel_instructions:
            prompt += "\n\nInstructions for this channel, in addition to the above:\n" + registry.turn.channel_instructions
        if line := channel_formatting(registry.turn.channel, registry.turn.show_sources):
            prompt += "\n\n" + line
        if forms := registry.forms():
            prompt += "\n\n" + FORM_INSTRUCTION.format(names=", ".join(forms))
        return prompt + registry.prompt()

    def evaluation_setup(self, org_id: str, target: Target, pipeline: PipelineSettings) -> tuple[list[str], dict[str, str | int]]:
        """The tools an evaluation of this target gives the agent, by the key of their setting, and what must stay the
        same while it runs."""
        # A fixed date, or a run could not continue after midnight.
        turn = Turn(org_id, target, pipeline, target.version, self.retrieval, testing=ToolTest(), today=date.min)
        registry = ToolRegistry(turn, self.tools, "")
        keys = [setting_key(operation) for operation in registry.operations.values()]
        tools = [(operation.name, operation.operation_id, operation.description, operation.schema.model_json_schema(),
                  registry.policy.guidance(operation)) for operation in registry.operations.values()]
        used = [tools, registry.limits, self.tools.definitions(org_id, registry.policy, keys), self.tools.web_setup(org_id, keys)]
        return keys, {
            "prompt_hash": digest(self.system_prompt(registry)),
            "tools_hash": digest(json.dumps(used, sort_keys=True)),
            "evidence_bytes": MAX_EVIDENCE_BYTES,
            "max_calls": MAX_CALLS,
        }

    async def run(self, request: ChatRequest, turn: Turn, trace: Trace = UNTRACED):
        """One turn. Once a write has been sent, whatever goes wrong afterwards is reported as a possible change: the
        user must not read a failure or "no answer" and ask for the same change again. An evaluation has no such user
        and needs the failure itself."""
        unconfirmed = ChatResponse(answer=CHANGE_UNCONFIRMED, status="conversation")
        if turn.delivery_id:
            # What an attempt cut off by a crash already sent.
            earlier = self.tools.writes.statuses(turn.org_id, turn.delivery_id)
            if "started" in earlier:
                return unconfirmed, None  # Nobody knows whether it was made, so nothing is sent again.
            turn.write_sent = "done" in earlier
        try:
            response, usage = await self.answer_turn(request, turn, trace)
        except Exception as error:
            if turn.evaluation or not turn.write_sent:
                raise
            logger.warning("A turn failed after a change was sent (%s)", type(error).__name__)
            return unconfirmed, None
        # A reply about changes the service accepted is fine, cited or not. One about an uncertain change never is.
        if turn.write_sent and (turn.writes_unknown or response.status == "no_answer"):
            return unconfirmed, usage
        return response, usage

    async def answer_turn(self, request: ChatRequest, turn: Turn, trace: Trace):
        if turn.events:
            turn.events.attach()
        registry = ToolRegistry(turn, self.tools, request.question)
        model = self.models.chat_model(turn.org_id, turn.pipeline)
        middleware = [
            ModelCallLimitMiddleware(run_limit=registry.max_calls + 1, exit_behavior="error"),
            registry.batch_guard(),
            registry.final_answer(),
        ]
        if turn.events:
            middleware.append(turn.events.observer())
        prompt = self.system_prompt(registry)
        build = partial(create_agent, model, tools=registry.tools(), system_prompt=prompt, middleware=middleware)
        messages = [m.model_dump() for m in request.history]
        messages.extend(registry.context)
        if turn.person:
            details = SENDER_DETAILS.format(details=turn.person.model_dump_json(exclude_none=True))
            messages.append({"role": "user", "content": details})
        messages.append({"role": "user", "content": request.question})
        try:
            async with model.root_async_client, asyncio.timeout(turn.seconds):
                given = {"messages": messages, "answer": {
                    "given": len(messages), "conditions": self.conditions(turn, prompt, registry)}}
                if turn.delivery_id:
                    result = await self.answer_saved(build, given, registry, trace)
                else:
                    result = await build().ainvoke(given, {"callbacks": trace.callbacks()})
            replies = [m for m in result["messages"][result["answer"]["given"] :] if isinstance(m, AIMessage)]
            if not replies:
                raise ServiceError(502, "The model returned an invalid tool call.")
            output = ModelAnswer.model_validate_json(replies[-1].text)
        except (BudgetExceeded, ModelCallLimitExceededError):
            return ChatResponse(answer=NO_ANSWER, status="no_answer"), None
        except TimeoutError as exc:
            raise ServiceError(504, TIMEOUT) from exc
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
        if not all(m.usage_metadata for m in replies):
            usage = None
        else:
            for group, source, field in (("input_token_details", "cache_read", "cached_tokens"),
                                         ("input_token_details", "cache_creation", "cache_write_tokens"),
                                         ("output_token_details", "reasoning", "reasoning_tokens")):
                usage[field] = sum((m.usage_metadata.get(group) or {}).get(source, 0) for m in replies)
        acted = turn.confirmation is not None or (turn.write_sent and not turn.writes_unknown)
        response = self.answer_response(output, list(turn.evidence.values()), acted=acted)
        if turn.testing:
            turn.testing.reply = output.answer
        # The form belongs to the model's own words, whether or not they also answer from the knowledge.
        if response.answer == output.answer and not turn.write_sent:
            response.form = registry.form(output.form)
        return response, usage

    @staticmethod
    def conditions(turn: Turn, prompt: str, registry: ToolRegistry) -> str:
        """What an answer began with. One cut off by a crash continues only while all of it is still the same."""
        tools = [(op.name, op.description, op.schema.model_json_schema()) for op in registry.operations.values()]
        used = [turn.version, turn.pipeline.provider, turn.pipeline.chat_model, prompt, tools]
        return hashlib.sha256(json.dumps(used, sort_keys=True).encode()).hexdigest()

    async def answer_saved(self, build, given: dict, registry: ToolRegistry, trace: Trace) -> dict:
        """Answers a channel message with every finished step saved, and continues from the last one after a crash."""
        turn = registry.turn
        thread = self.checkpoints.thread(turn.org_id, turn.delivery_id)
        config = {"configurable": {"thread_id": thread}, "callbacks": trace.callbacks()}
        async with self.checkpoints.open() as saver:
            agent = build(checkpointer=saver)
            try:
                saved = await agent.aget_state(config)
                resumed = saved.values.get("answer", {}).get("conditions") == given["answer"]["conditions"]
                if resumed:
                    registry.restore(saved.values)
            except Exception as error:  # Whatever is wrong with it, the answer can start over.
                logger.warning("The saved progress of an answer could not be read (%s)", type(error).__name__)
                resumed = False
            if resumed:
                trace.note(resumed=True)
                # Not "is anything next?": a step can be finished and saved while the one after it is not planned yet.
                # A finished answer has nothing left to run and is returned as it was saved.
                return await agent.ainvoke(None, config, durability="sync")
            if turn.write_sent:
                raise ServiceError(409, "An interrupted answer made a change and cannot be continued.")
            await saver.adelete_thread(thread)
            return await agent.ainvoke(given, config, durability="sync")

    def chat(
        self,
        org_id: str,
        request: ChatRequest,
        target: Target,
        *,
        events=None,
        channel: Literal["hosted", "widget", "response_api", "slack", "gmail", "telegram", "vapi", "whatsapp"] | None = None,
        channel_id: str | None = None,
        instructions: str = "",
        previous_urls=(),
        user_id=None,
        person: Person | None = None,
        show_sources: bool = True,
        can_confirm: bool = False,
        public_replies=(),
        delivery_id: str | None = None,
        conversation_id: str | None = None,
        seconds: float = TURN_SECONDS,
    ) -> ChatResponse:
        """`public_replies` are the earlier replies that rest on public data alone. Any other may repeat private text.
        `delivery_id` is the received channel message this answers, which a worker may have to answer a second time."""
        with self.tracing.answer(org_id, channel=channel or "workspace", version=target.version,
                                 conversation=conversation_id) as trace:
            pipeline = self.versions.pipeline(org_id, target)
            turn = Turn(org_id, target, pipeline, target.version, self.retrieval, events, user_id=user_id,
                        channel=channel, channel_id=channel_id, channel_instructions=instructions, person=person,
                        show_sources=show_sources, can_confirm=can_confirm, delivery_id=delivery_id, seconds=seconds,
                        said=tuple(m.content for m in request.history if m.role == "user"),
                        private_replies=tuple(m.content for m in request.history
                                              if m.role == "assistant" and m.content not in public_replies))
            turn.web_urls.update(dict.fromkeys(previous_urls))
            if channel is None:
                channel = "draft" if target.kind == "draft" else "version"
            with self.usage.scope(org_id, channel, version=target.version):
                response, usage = asyncio.run(self.run(request, turn, trace))
                if events is not None:
                    events.usage = usage
                    # Stopped after the model finished: the answer is not kept, so its trace may not hold it either.
                    events.check()
            trace.finish(self.outcome(response), request.question, response.answer)
        # A card belongs to a reply that asks for it.
        if response.status != "no_answer":
            turn.trace.confirmation = turn.confirmation
        return response.model_copy(update={"retrieval": turn.trace})

    @staticmethod
    def outcome(response: ChatResponse) -> str:
        return "change_unconfirmed" if response.answer == CHANGE_UNCONFIRMED else response.status

    @staticmethod
    def answer_response(output: ModelAnswer, context: list[Citation], *, acted: bool = False) -> ChatResponse:
        """The model's own words are the reply. NO_ANSWER replaces them only when they cannot be shown: empty text, a
        citation this turn did not supply, or a factual answer that cites nothing. A reply that names its sources only
        in `citation_ids` is cited too: models often leave the marker out of a short one. When the turn
        made changes the service accepted, or asks to confirm a delete (`acted`), "Task created" needs no source."""
        by_id = {citation.id: citation for citation in context}
        inline = list(dict.fromkeys(
            int(n) for n in re.findall(r"\[(\d{1,8})\](?!\()", output.answer)
            if not 1000 <= int(n) <= 2999 or int(n) in by_id
        ))
        cited = inline or list(dict.fromkeys(output.citation_ids))
        status = None
        if output.answer.strip() and set(inline) <= by_id.keys():
            if output.kind == "insufficient_information":
                status, cited = "no_answer", inline
            elif cited and set(cited) <= by_id.keys():
                status = "answered"
            elif not cited and (acted or output.kind == "conversation"):
                status = "conversation"
        if status is None:
            return ChatResponse(answer=NO_ANSWER, status="no_answer")
        return ChatResponse(answer=output.answer, status=status, citations=[by_id[i] for i in cited])

    def evaluate(self, org_id: str, target: Target, question: str, pipeline: PipelineSettings, testing: ToolTest, *,
                 run_id: str | None = None) -> TestedAnswer:
        """One question answered as in chat, with the tools of what is tested. `testing` says which of them really run."""
        turn = Turn(org_id, target, pipeline, target.version, self.retrieval, testing=testing)
        with (self.tracing.answer(org_id, channel="evaluation", version=target.version, conversation=run_id) as trace,
              self.usage.within(org_id, "evaluation")):
            response, _ = asyncio.run(self.run(ChatRequest(question=question), turn, trace))
            trace.finish(self.outcome(response), question, response.answer)
        return TestedAnswer(answer=response.answer, original=None if testing.reply == response.answer else testing.reply,
                            citations=response.citations, searched=turn.searched, tools=testing.calls,
                            passages=[passage for passage in turn.evidence.values() if passage.kind == "indexed"])
