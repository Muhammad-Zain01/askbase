"""One-way projection of a turn onto AgentDock's public event contract."""

import asyncio
import json
from contextvars import ContextVar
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
    "lookup_company": "Looking up a company",
    "monid_discover": "Finding a data tool",
    "monid_inspect": "Reading the tool's fields",
    "monid_run": "Getting the data",
}


# The record of the call that is running, for the code that reads a service's reply.
current_step: ContextVar[dict | None] = ContextVar("current_step", default=None)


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
        self.send = send
        self.visible = visible
        self.public = public
        self.run = uuid4().hex
        self.phase = uuid4().hex
        self.sequence = 0
        # What this run's audience may see. Empty when activity is hidden from it.
        self.activity = []
        # Every call in order for the organization's own records, whatever the audience may see. `response` is what the
        # assistant was given and `reply` a failed service's own words. Neither is ever sent as an event.
        self.steps: list[dict] = []
        # The step that first supplied each piece of evidence, by its citation ID.
        self.found_in: dict[int, int] = {}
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

    def restore(self, calls: list[tuple[dict, list[int]]]) -> None:
        """The finished calls of an answer that continues after a crash, in order, with the evidence each supplied."""
        for number, (step, identifiers) in enumerate(calls):
            self.steps.append(step)
            for identifier in identifiers:
                self.found_in.setdefault(identifier, number)

    def observer(self):
        @wrap_tool_call
        async def observe(request, handler):
            if request.tool is None:
                return await handler(request)
            name = request.tool.name
            metadata = request.tool.metadata or {}
            details = {key: metadata[key] for key in ("label", "provider") if metadata.get(key)}
            step = dict(name=name, **details, status="running")
            number = len(self.steps)
            self.steps.append(step)
            if self.visible:
                data = {} if self.public else details
                # Local opaque IDs prevent provider-generated IDs leaking private input.
                call = dict(name="knowledge" if self.public else name, input=data, toolCallId=uuid4().hex)
                item = dict(**call, status="running")
                self.activity.append(item)
                self.emit("tool.called", toolCall=call)
                label = PROGRESS.get(name, data.get("label", "Using tool"))
                self.emit("tool.progress", toolCallId=call["toolCallId"], content=[{"type": "text", "text": label}])
            started = perf_counter()
            success = False
            kept = {}
            token = current_step.set(step)
            try:
                result = await handler(request)
                success = result.status == "success"
                if isinstance(result.content, str):
                    step["response"] = result.content
                result.artifact = {**(result.artifact or {}), "step": kept, "number": number}
                return result
            finally:
                current_step.reset(token)
                if success:
                    step.pop("reply", None)
                step["status"] = "complete" if success else "failed"
                step["elapsed"] = round((perf_counter() - started) * 1000)
                if success and isinstance(result.content, str) and not metadata.get("guidance"):
                    supplied = [row["id"] for row in json.loads(result.content)]
                    step["count"] = len(supplied)
                    for identifier in supplied:
                        self.found_in.setdefault(identifier, number)
                # A service's own words stay out of the graph's state, which a trace may include.
                kept.update({key: value for key, value in step.items() if key != "reply"})
                if self.visible:
                    output = {} if self.public else {key: step[key] for key in ("count", "elapsed") if key in step}
                    item.update(output, status=step["status"])
                    if success:
                        self.emit("tool.completed", result={**call, "output": output})
                    else:
                        self.emit("tool.failed", error={**call, "error": "Tool execution failed."})

        return observe
