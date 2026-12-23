"""Bridge a synchronous, session-serialized service to an abortable browser stream."""

import asyncio
import logging
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore, Lock

from fastapi.responses import StreamingResponse

from app.agent_events.wire import Events, frame
from app.core.errors import PUBLIC_FAILURE, safe_error_message

logger = logging.getLogger(__name__)


class ChatPool:
    """Separate chat generation from FastAPI's shared I/O workers. Do not queue unbounded turns."""
    def __init__(self, capacity, share=None):
        self.slots = BoundedSemaphore(capacity)
        # How many slots one owner may hold, so a busy one leaves some for the others.
        self.share = share or capacity
        self.held = Counter()
        self.lock = Lock()
        self.executor = ThreadPoolExecutor(max_workers=capacity, thread_name_prefix="chat")

    def submit(self, work, owner=""):
        with self.lock:
            if self.held[owner] >= self.share or not self.slots.acquire(blocking=False):
                return None
            self.held[owner] += 1
        try:
            task = self.executor.submit(work)
        except BaseException:
            self.release(owner)
            raise
        task.add_done_callback(lambda _: self.release(owner))
        return task

    def release(self, owner):
        with self.lock:
            self.held[owner] -= 1
            if not self.held[owner]:
                del self.held[owner]
        self.slots.release()

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)


def stream_turn(execute, *, public: bool, visible: bool, pool: ChatPool):
    async def stream():
        loop = asyncio.get_running_loop()
        # Event production is bounded by the turn budget, including parallel batches.
        queue = asyncio.Queue()
        events = Events(
            lambda event: loop.call_soon_threadsafe(queue.put_nowait, event), visible=visible, public=public
        )

        events.browser = True

        def produce():
            events.emit("run.started")
            try:
                result = execute(events)
                data = result.model_dump()
                if not events.visible:
                    if data.get("retrieval"):
                        data["retrieval"].pop("activity", None)
                    data.pop("activity", None)
                if data.get("form") is None:
                    data.pop("form", None)
                message_id = data.get("message_id") or data["id"]
                events.finish(message_id, data.pop("answer"), data)
            except asyncio.CancelledError:
                events.emit("run.cancelled", reason="Stopped")
            except Exception as exc:
                # The visitor sees a generic message. The operator needs the reason, without any input values.
                cause = exc.__cause__
                where = [(e["type"], e["loc"]) for e in cause.errors(include_input=False)] if hasattr(cause, "errors") else ""
                logger.warning("A chat turn failed: %s: %s %s %s", type(exc).__name__, safe_error_message(exc),
                               type(cause).__name__ if cause else "", where)
                message = PUBLIC_FAILURE if public else safe_error_message(exc)
                events.emit("run.failed", code="answer_failed", message=message)

        task = pool.submit(produce)
        if task is None:
            events.emit("run.started")
            events.emit("run.failed", code="busy", message="All chat slots are busy. Try again shortly.")
        try:
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=10)
                except TimeoutError:
                    yield ": ping\n\n"
                    continue
                yield frame(event)
                if event["type"] in ("run.failed", "run.cancelled", "run.completed"):
                    break
        finally:
            events.cancel()
            if task is not None:
                task.cancel()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
