"""One-way projection of a turn onto AgentDock's public event contract."""

import asyncio
import json
from datetime import datetime, timezone
from threading import Event
from time import perf_counter
from uuid import uuid4

from langchain.agents.middleware import wrap_tool_call


PROGRESS = {
    "retrieve_knowledge": "Searching knowledge",
    "search_web": "Searching the web",
    "search_news": "Searching news",
    "scrape_page": "Reading page",
    "map_site": "Mapping website",
    "crawl_site": "Crawling website",
    "research_web": "Researching the web",
}


def saved_activity(items: list[dict]) -> list[dict]:
    """Project older records through today's activity boundary before returning history."""
    fields = ("name", "toolCallId", "status", "elapsed", "count")
    result = []
    for item in items:
        public = {key: item[key] for key in fields if key in item}
        metadata = item.get("input", {})
        public["input"] = {key: metadata[key] for key in ("label", "provider") if key in metadata}
        result.append(public)
    return result


def frame(event):
    return "data: " + json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n\n"


class Events:
    def __init__(self, send, *, visible: bool, public: bool):
        self.browser = False
        self.approval_proof = None
        self.proposal = None
        self.review_id = None
        self.send = send
        self.visible = visible
        self.public = public
        self.run = uuid4().hex
        self.phase = uuid4().hex
        self.sequence = 0
        self.activity = []
        self.usage: dict[str, int] | None = None
        self.stopped = Event()
        self.task = None

    def attach(self):
        self.task = asyncio.current_task()
        self.check()

    def check(self):
        if self.stopped.is_set():
            raise asyncio.CancelledError()

    def cancel(self):
        self.stopped.set()
        if self.task and not self.task.done():
            self.task.get_loop().call_soon_threadsafe(self.task.cancel)

    def emit(self, kind, **data):
        self.sequence += 1
        self.send(
            dict(
                protocolVersion=3,
                eventId=f"{self.run}:{self.sequence}",
                runId=self.run,
                logicalSequence=self.sequence,
                phaseId=self.phase,
                sequence=self.sequence,
                timestamp=datetime.now(timezone.utc).isoformat(),
                type=kind,
                **data,
            )
        )

    def finish(self, message_id, answer, metadata):
        content = [{"type": "text", "text": answer}, {"type": "custom", "name": "askbase.answer", "data": metadata}]
        self.emit("message.started", role="assistant", messageId=message_id)
        self.emit("message.completed", role="assistant", messageId=message_id, content=content)
        self.emit("run.completed", finishReason="stop", content=content)

    def observer(self):
        @wrap_tool_call
        async def observe(request, handler):
            if not self.visible or request.tool is None:
                return await handler(request)
            name = request.tool.name
            data = {}
            if not self.public:
                metadata = request.tool.metadata or {}
                if label := metadata.get("label"):
                    data["label"] = label
                if provider := metadata.get("provider"):
                    data["provider"] = provider
            # Local opaque IDs prevent provider-generated IDs leaking private input.
            call = dict(name="knowledge" if self.public else name, input=data, toolCallId=uuid4().hex)
            item = dict(**call, status="running")
            self.activity.append(item)
            self.emit("tool.called", toolCall=call)
            label = PROGRESS.get(name, data.get("label", "Using tool"))
            self.emit("tool.progress", toolCallId=call["toolCallId"], content=[{"type": "text", "text": label}])
            started = perf_counter()
            success = False
            try:
                result = await handler(request)
                success = result.status == "success"
                return result
            finally:
                item["status"] = "complete" if success else "failed"
                if not self.public:
                    item["elapsed"] = round((perf_counter() - started) * 1000)
                if success:
                    output = {}
                    if not self.public and isinstance(result.content, str):
                        output["count"] = len(json.loads(result.content))
                        output["elapsed"] = item["elapsed"]
                        item.update(output)
                    self.emit("tool.completed", result={**call, "output": output})
                else:
                    self.emit("tool.failed", error={**call, "error": "Tool execution failed."})

        return observe
