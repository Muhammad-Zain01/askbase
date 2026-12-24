"""Run the same scoped conversation services behind the two OpenAI text protocols."""
import asyncio
import re
from collections.abc import Callable
from dataclasses import dataclass
from time import time
from uuid import UUID

from fastapi.responses import StreamingResponse

from app.agent_events.openai_wire import HEADERS, Answer, Output, RequestBody
from app.agent_events.stream import ChatPool
from app.agent_events.wire import Events
from app.controllers.conversation_controller import ConversationController
from app.controllers.visitor_controller import VisitorController
from app.core.errors import ServiceError
from app.schemas.assistant import VisitorQuestion
from app.schemas.rag import ChatRequest

Turn = Callable[[Events], Answer]


@dataclass(frozen=True)
class OpenAIController:
    pool: ChatPool
    prepare: Callable[[RequestBody, str, str | None], Turn]
    public: bool

    @classmethod
    def visitor(cls, controller: VisitorController, org_id: str, channel_id: str, *,
                caller: str = "", key_id: str | None = None):
        """A browser is limited by its address, `caller`, and a program by its key."""
        assistant, _, _ = controller.service.open(org_id, channel_id)

        def prepare(body: RequestBody, identifier: str, previous: str | None) -> Turn:
            if body.model != "askbase":
                raise ServiceError(400, "Select the askbase model.")
            if previous:
                controller.service.history.require_parent(org_id, channel_id, previous, assistant["history_retention_days"])
            if key_id:
                controller.limiter.hit("key", key_id)
            else:
                controller.limiter.hit(f"visitor:{channel_id}", caller)
            question = VisitorQuestion(question=body.question, previous_exchange_id=previous)
            return lambda events: controller.service.answer(org_id, channel_id, question, events,
                                                            response_id=identifier, key_id=key_id)

        return cls(controller.pool, prepare, True)

    @classmethod
    def workspace(cls, controller: ConversationController, org_id: str, user_id: str):
        def prepare(body: RequestBody, identifier: str, previous: str | None) -> Turn:
            if not re.fullmatch(r"draft|latest|v[1-9][0-9]{0,8}", body.model):
                raise ServiceError(400, "Choose draft, latest or a version such as v1.")
            return controller.service.prepare(org_id, user_id, ChatRequest(question=body.question, target=body.model),
                                              previous_id=str(UUID(previous)) if previous else None,
                                              reply_id=str(UUID(identifier)))

        return cls(controller.pool, prepare, False)

    def run(self, body: RequestBody) -> dict | StreamingResponse:
        events = Events(lambda _: None, public=self.public, visible=False)
        output = Output(body, events.run, int(time()))
        prior = body.previous_response_id
        turn = self.prepare(body, events.run, prior[-32:] if prior else None)
        task = self.pool.submit(lambda: turn(events))
        if task is None:
            raise ServiceError(503, "All chat slots are busy. Try again shortly.")
        if not body.stream:
            return output.completed(task.result(), events.usage)

        async def stream():
            future = asyncio.wrap_future(task)
            try:
                yield output.initial()
                while not future.done():
                    done, _ = await asyncio.wait([future], timeout=10)
                    if not done:
                        yield ": ping\n\n"
                try:
                    result = future.result()
                except Exception:
                    yield output.failure()
                    return
                for chunk in output.finish(result, events.usage):
                    yield chunk
            finally:
                events.cancel()
                future.cancel()

        return StreamingResponse(stream(), media_type="text/event-stream", headers=HEADERS)
