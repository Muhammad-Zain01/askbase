"""Bridge a synchronous, session-serialized service to an abortable browser stream."""

import asyncio

from fastapi.responses import StreamingResponse

from app.agent_events.wire import Events, frame
from app.core.errors import safe_error_message


def stream_turn(execute, *, public: bool, visible: bool):
    async def stream():
        loop = asyncio.get_running_loop()
        # Four tools produce at most twelve frames plus the run and answer.
        queue = asyncio.Queue(maxsize=24)
        events = Events(
            lambda event: loop.call_soon_threadsafe(queue.put_nowait, event), visible=visible, public=public
        )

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
                events.finish(message_id, data.pop("answer"), data)
            except asyncio.CancelledError:
                events.emit("run.cancelled", reason="Stopped")
            except Exception as exc:
                message = "The assistant could not answer. Try again." if public else safe_error_message(exc)
                events.emit("run.failed", code="answer_failed", message=message)

        task = asyncio.create_task(asyncio.to_thread(produce))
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
            task.cancel()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
