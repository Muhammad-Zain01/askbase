"""Bridge a synchronous, session-serialized service to an abortable browser stream."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore

from fastapi.responses import StreamingResponse

from app.agent_events.wire import Events, frame
from app.core.errors import PUBLIC_FAILURE, safe_error_message


class ChatPool:
    """Separate chat generation from FastAPI's shared I/O workers. Do not queue unbounded turns."""
    def __init__(self, capacity):
        self.slots = BoundedSemaphore(capacity)
        self.executor = ThreadPoolExecutor(max_workers=capacity, thread_name_prefix="chat")

    def submit(self, work):
        if not self.slots.acquire(blocking=False):
            return None
        try:
            task = self.executor.submit(work)
        except BaseException:
            self.slots.release()
            raise
        task.add_done_callback(lambda _: self.slots.release())
        return task

    def close(self):
        self.executor.shutdown(wait=True, cancel_futures=True)


def stream_turn(execute, *, public: bool, visible: bool, pool: ChatPool, proof=None):
    async def stream():
        loop = asyncio.get_running_loop()
        # Event production is bounded by the turn budget, including parallel batches.
        queue = asyncio.Queue()
        events = Events(
            lambda event: loop.call_soon_threadsafe(queue.put_nowait, event), visible=visible, public=public
        )

        events.browser = True
        events.approval_proof = proof

        def produce():
            events.emit("run.started")
            try:
                result = execute(events)
                data = result.model_dump()
                if not events.visible:
                    if data.get("retrieval"):
                        data["retrieval"].pop("activity", None)
                    data.pop("activity", None)
                message_id = data.get("message_id") or data["id"]
                if events.review_id:
                    data["review_id"] = events.review_id
                events.finish(message_id, data.pop("answer"), data)
            except asyncio.CancelledError:
                events.emit("run.cancelled", reason="Stopped")
            except Exception as exc:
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
