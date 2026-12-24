"""Answer one turn of a phone call. Once the key is accepted the caller always hears something: Vapi ends a call on any
HTTP error, so a pause, a limit or a failure is spoken instead."""
import asyncio
import logging
from concurrent.futures import Future
from dataclasses import dataclass
from hashlib import sha256
from time import time

from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from app.agent_events.openai_wire import DONE, HEADERS, chat_object, frame
from app.agent_events.speech import spoken
from app.agent_events.stream import ChatPool
from app.agent_events.wire import Events
from app.core.errors import TIMEOUT, ServiceError, safe_error_message
from app.core.rate_limit import RateLimiter
from app.schemas.assistant import VisitorQuestion
from app.schemas.channels import VapiConfig
from app.schemas.vapi import VapiRequest
from app.services.channel_service import ChannelService
from app.services.key_service import KeyAccess
from app.services.visitor_service import NotServing, VisitorService

logger = logging.getLogger(__name__)

# How long a caller waits before the waiting message, and before we give up. Vapi itself gives up after 20 seconds unless
# its assistant is told otherwise.
WAITING_SECONDS = 2.5
CALL_SECONDS = 18
PING_SECONDS = 10


@dataclass
class CallTurn:
    """`task` is the answer being written, or None when `text` is already all there is to say."""

    access: KeyAccess
    config: VapiConfig
    events: Events
    text: str = ""
    task: Future | None = None
    # The channel's saved problem when the turn began, so an unchanged one is not written again.
    problem: str | None = None

    def stop(self):
        if self.task:
            self.events.cancel()
            self.task.cancel()


class VapiController:
    def __init__(self, visitors: VisitorService, channels: ChannelService, call_limit: RateLimiter,
                 daily_limit: RateLimiter, pool: ChatPool):
        self.visitors = visitors
        self.channels = channels
        self.call_limit = call_limit
        self.daily_limit = daily_limit
        self.pool = pool

    async def respond(self, access: KeyAccess, raw: bytes, begun: float) -> dict | StreamingResponse:
        try:
            body = VapiRequest.model_validate_json(raw)
        except ValidationError:
            raise ServiceError(400, "Send a chat completion request as JSON.") from None
        turn = await run_in_threadpool(self.start, access, body)
        created = int(time())

        def chunk(delta: dict, reason: str | None = None) -> str:
            return frame(chat_object(turn.events.run, body.model_name, created, stream=True, choices=[
                dict(index=0, delta=delta, finish_reason=reason)]))

        if body.stream is not True:
            text = turn.text
            if turn.task:
                try:
                    await self.finished(turn, begun + CALL_SECONDS)
                    text = await run_in_threadpool(self.settle, turn)
                finally:
                    turn.stop()
            return chat_object(turn.events.run, body.model_name, created, stream=False, choices=[
                dict(index=0, finish_reason="stop", message=dict(role="assistant", content=text))])

        async def stream():
            try:
                yield chunk({"role": "assistant", "content": ""})
                text = turn.text
                if turn.task:
                    if not await self.finished(turn, begun + WAITING_SECONDS) and turn.config.waiting_message:
                        yield chunk({"content": turn.config.waiting_message + " <flush /> "})
                    loop, deadline = asyncio.get_running_loop(), begun + CALL_SECONDS
                    while not await self.finished(turn, min(deadline, loop.time() + PING_SECONDS)):
                        if loop.time() >= deadline:
                            break
                        yield ": ping\n\n"
                    text = await run_in_threadpool(self.settle, turn)
                if text:
                    yield chunk({"content": text})
                yield chunk({}, "stop")
                yield DONE
            finally:
                # The caller hung up or talked over us, or a tool still runs in its thread after the deadline.
                turn.stop()

        return StreamingResponse(stream(), media_type="text/event-stream", headers=HEADERS)

    @staticmethod
    async def finished(turn: CallTurn, until: float) -> bool:
        """Waits for the answer until this moment of the loop's clock. A tool may hold the turn's thread longer."""
        loop, done = asyncio.get_running_loop(), asyncio.Event()

        def wake(_):
            try:
                loop.call_soon_threadsafe(done.set)
            except RuntimeError:
                pass  # The server stopped while the thread was still busy.

        turn.task.add_done_callback(wake)
        try:
            async with asyncio.timeout_at(until):
                await done.wait()
        except TimeoutError:
            pass
        return turn.task.done()

    def start(self, access: KeyAccess, body: VapiRequest) -> CallTurn:
        channel = self.channels.channel(access.org_id, access.channel_id)
        config = VapiConfig(**channel["config"])
        turn = CallTurn(access, config, Events(lambda _: None, public=True, visible=False),
                        problem=channel["state"].get("last_error"))
        question = body.words(config.notices())
        if not question:
            return turn
        try:
            self.visitors.open(access.org_id, access.channel_id)
            self.limit(turn, body.thread)
            turn.task = self.pool.submit(lambda: self.visitors.answer(
                access.org_id, access.channel_id, VisitorQuestion(question=question), turn.events,
                key_id=access.key_id, thread=body.thread, seconds=CALL_SECONDS), owner=access.channel_id)
            if turn.task is None:
                logger.warning("A call was not answered: every call slot is busy")
                turn.text = config.trouble_message
        except NotServing:
            turn.text = config.paused_message
        except Exception as error:
            logger.warning("A call was not answered: %s: %s", type(error).__name__, safe_error_message(error))
            turn.text = config.trouble_message
        return turn

    def limit(self, turn: CallTurn, thread: str | None) -> None:
        """All calls share the channel's key, so callers are limited by their call and the channel as a whole."""
        access, config = turn.access, turn.config
        if thread:
            self.call_limit.hit(f"call:{access.channel_id}", sha256(thread.encode()).hexdigest())
        self.channels.channel_limit.hit("channel", access.channel_id)
        if config.daily_limit:
            try:
                self.daily_limit.hit("channel-day", access.channel_id, config.daily_limit)
            except ServiceError as error:
                if error.status_code == 429:
                    self.note(access, f"This channel reached its limit of {config.daily_limit:,} answers in 24 hours.", turn.problem)
                raise

    def settle(self, turn: CallTurn) -> str:
        """What the caller hears at the end of the wait. The channel may have been switched off meanwhile."""
        problem, text = None, ""
        try:
            if not turn.task.done():
                problem = TIMEOUT
            else:
                answer = turn.task.result()
                text = spoken(answer.answer, [citation.id for citation in answer.citations])
        except (Exception, asyncio.CancelledError) as error:
            problem = safe_error_message(error)
            logger.warning("A call turn failed: %s: %s", type(error).__name__, problem)
        try:
            if not self.channels.is_enabled(turn.access.org_id, turn.access.channel_id):
                return turn.config.paused_message
            self.note(turn.access, problem, turn.problem)
        except Exception as error:
            logger.warning("Could not check the channel of a call: %s", type(error).__name__)
        return text or turn.config.trouble_message

    def note(self, access: KeyAccess, problem: str | None, before: str | None) -> None:
        """Writes only a change: a busy line answers often."""
        if problem != before:
            self.channels.record(access.org_id, access.channel_id, problem)
