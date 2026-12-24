"""One Langfuse trace per answer, sent to the organization's own project. The SDK only turns an answer into spans: it
holds no key and cannot reach a network. What leaves is rebuilt here from a list of allowed attributes, and one
background thread sends it. Nothing here may fail or delay an answer."""

import asyncio
import logging
import os
from collections import deque
from collections.abc import Awaitable, Callable, Iterator
from contextlib import ExitStack, contextmanager
from contextvars import Context, ContextVar
from dataclasses import dataclass, field
from importlib.metadata import version as installed
from threading import Lock, Thread
from time import monotonic
from uuid import uuid4

import httpx
from langchain_core.messages import BaseMessage
from opentelemetry import context as otel_context
from opentelemetry.exporter.otlp.proto.common.trace_encoder import encode_spans
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import ReadableSpan, SpanProcessor, TracerProvider
from opentelemetry.sdk.trace.sampling import ALWAYS_ON
from opentelemetry.sdk.util.instrumentation import InstrumentationScope
from opentelemetry.trace import Status

from app.core.errors import ServiceError, safe_error_message
from app.models.observability import LangfuseConnection
from app.repositories.observability_repository import ObservabilityRepository
from app.repositories.provider_repository import ProviderRepository
from app.services.observability_service import authorization
from app.services.release_service import VERSION_FILE
from app.tools.outbound import outbound

logger = logging.getLogger(__name__)

NAME = "AskBase answer"
SDK = "langfuse-sdk"
# Langfuse chooses how it stores a trace by this version.
SDK_VERSION = installed("langfuse")
SEND_SECONDS = 10
CLOSE_SECONDS = 5
NOTE_SECONDS = 60
# What may wait or be held in memory. Beyond it, traces are dropped, never answers.
MAX_SPANS = 300
MAX_WAITING = 200
MAX_WAITING_PER_ORG = 20
MAX_SENDING = 8
MAX_BYTES = 4 * 1024 * 1024

# Sent for every step. Anything the SDK adds in a new release stays private until it is listed here.
ALLOWED = frozenset({
    "langfuse.observation.type", "langfuse.observation.level", "langfuse.observation.model.name",
    "langfuse.observation.usage_details", "langfuse.trace.name", "langfuse.trace.tags", "session.id",
    "langfuse.internal.is_app_root",
})
CONTENT = frozenset({"langfuse.observation.input", "langfuse.observation.output"})


class Offline(httpx.BaseTransport):
    def handle_request(self, request):
        raise httpx.ConnectError("The tracing SDK has no network access.")


class Discard:
    """Stands where the SDK expects an exporter of its own."""

    def export(self, spans):
        from opentelemetry.sdk.trace.export import SpanExportResult
        return SpanExportResult.SUCCESS

    def shutdown(self):
        pass

    def force_flush(self, timeout_millis=0):
        return True


# Whether the answer being recorded keeps its messages. Off, the SDK never holds any of them.
keeping: ContextVar[bool] = ContextVar("keeping", default=False)


def plain(data):
    """What people can read in a step: roles, text, and tool names and arguments. A provider's signed parts, saved
    progress and the records AskBase keeps beside a tool result are left out, and an unknown object is only named."""
    if data is None or isinstance(data, (str, int, float, bool)):
        return data
    if isinstance(data, BaseMessage):
        said = {"role": data.type, "content": data.text}
        if calls := getattr(data, "tool_calls", None):
            said["tool_calls"] = [{"name": call["name"], "args": plain(call["args"])} for call in calls]
        return said
    if isinstance(data, dict):
        # A message the SDK already turned into a dictionary still carries the provider's own parts. The other two are
        # AskBase's bookkeeping in AnswerState.
        return {str(key): plain(value) for key, value in data.items()
                if not (key == "additional_kwargs" and "role" in data)
                and not (key in ("answer", "progress") and isinstance(value, dict))}
    if isinstance(data, (list, tuple)):
        return [plain(item) for item in data]
    return type(data).__name__


def mask(*, data, **_):
    return plain(data) if keeping.get() else None


@dataclass
class Trace:
    """One answer being recorded. Off, every method does nothing."""

    org_id: str = ""
    revision: str = ""
    content: bool = False
    client: str = ""
    trace_id: str = ""
    spans: list[ReadableSpan] = field(default_factory=list)
    # What AskBase says about the whole answer, set on its first step.
    facts: dict[str, str | bool] = field(default_factory=dict)
    question: str | None = None
    reply: str | None = None

    @property
    def on(self) -> bool:
        return bool(self.trace_id)

    def callbacks(self) -> list:
        if not self.on:
            return []
        from langfuse.langchain import CallbackHandler
        handler = CallbackHandler(public_key=self.client)
        # Each event takes far less time than passing it to another thread and back, which is what LangChain does otherwise.
        handler.run_inline = True
        return [handler]

    def note(self, **facts: str | bool) -> None:
        if self.on:
            self.facts.update(facts)

    def finish(self, outcome: str, question: str, reply: str) -> None:
        """How the answer ended, and what the person read. Langfuse gets the words only if the organization sends them."""
        if self.on:
            self.facts["outcome"] = outcome
            if self.content:
                self.question, self.reply = question, reply

    def attributes(self) -> dict[str, str | bool]:
        own = {f"langfuse.observation.metadata.{name}": value for name, value in self.facts.items()}
        if self.facts.get("outcome") == "failed":
            own["langfuse.observation.level"] = "ERROR"
        if self.content and self.reply is not None:
            own |= {"langfuse.observation.input": self.question, "langfuse.observation.output": self.reply}
        return own


UNTRACED = Trace()


class Recorder(SpanProcessor):
    """Collects each finished step under its own answer, whichever thread it ended in."""

    def __init__(self):
        self.traces: dict[int, Trace] = {}

    def on_end(self, span: ReadableSpan) -> None:
        trace = self.traces.get(span.context.trace_id)
        # The first step ends last, so it always has a place.
        if trace and (span.parent is None or len(trace.spans) < MAX_SPANS):
            trace.spans.append(span)


class Sender:
    """One thread with its own event loop. An organization's traces go one at a time, so a slow server holds up nobody
    else. `deliver` returns whether the server could be reached."""

    def __init__(self, deliver: Callable[[Trace], Awaitable[bool]]):
        self.deliver = deliver
        self.loop = asyncio.new_event_loop()
        self.waiting: dict[str, deque[Trace]] = {}
        self.tasks: set[asyncio.Task] = set()
        self.slots = asyncio.Semaphore(MAX_SENDING)
        self.thread = Thread(target=self.loop.run_forever, name="langfuse-sender", daemon=True)
        self.thread.start()

    def submit(self, trace: Trace) -> None:
        # An empty context: the answer's usage scope and current step must not follow the trace into this thread.
        self.loop.call_soon_threadsafe(self.add, trace, context=Context())

    def add(self, trace: Trace) -> None:
        busy = trace.org_id in self.waiting
        queue = self.waiting.setdefault(trace.org_id, deque())
        if len(queue) >= MAX_WAITING_PER_ORG or sum(map(len, self.waiting.values())) >= MAX_WAITING:
            return
        queue.append(trace)
        if not busy:
            task = self.loop.create_task(self.drain(trace.org_id, queue))
            self.tasks.add(task)
            task.add_done_callback(self.tasks.discard)

    async def drain(self, org_id: str, queue: deque[Trace]) -> None:
        try:
            while queue:
                async with self.slots:
                    reached = await self.deliver(queue.popleft())
                if not reached:
                    queue.clear()
        except Exception as error:
            logger.warning("A trace could not be sent (%s)", type(error).__name__)
        finally:
            del self.waiting[org_id]

    async def finish(self, seconds: float) -> None:
        if self.tasks:
            _, late = await asyncio.wait(set(self.tasks), timeout=seconds)
            for task in late:
                task.cancel()
            await asyncio.gather(*late, return_exceptions=True)

    def close(self, seconds: float) -> None:
        asyncio.run_coroutine_threadsafe(self.finish(seconds), self.loop).result(seconds + 2)
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(2)


def payload(trace: Trace, public_key: str, version: str, *, content: bool) -> bytes:
    """The steps as OTLP, rebuilt from what is allowed. Error text, events and links never leave: any of them may quote
    a message, a provider or a key. AskBase's own safe error is among the facts."""
    allowed = ALLOWED | CONTENT if content else ALLOWED
    # Older servers refuse a trace whose scope names another public key than the one that signs in.
    scope = InstrumentationScope(SDK, version=SDK_VERSION, attributes={"public_key": public_key})
    own = {key: value for key, value in trace.attributes().items() if content or key not in CONTENT}
    resource = Resource({"service.name": "askbase", "service.version": version})
    return encode_spans([
        ReadableSpan(
            name=span.name, context=span.context, parent=span.parent, resource=resource, kind=span.kind,
            attributes={key: value for key, value in span.attributes.items() if key in allowed}
            | (own if span.parent is None else {}),
            status=Status(span.status.status_code), start_time=span.start_time, end_time=span.end_time,
            instrumentation_scope=scope,
        ) for span in trace.spans
    ]).SerializeToString()


class AnswerTracing:
    def __init__(self, repository: ObservabilityRepository, providers: ProviderRepository,
                 resolve: Callable[[str], list[str]]):
        self.repository = repository
        self.providers = providers
        self.resolve = resolve
        self.version = VERSION_FILE.read_text().strip()
        self.recorder = Recorder()
        self.lock = Lock()
        self.client = None
        self.closed = False
        self.name = f"askbase-{uuid4().hex}"
        self.sender: Sender | None = None
        self.noted: dict[str, tuple[str, str | None, float]] = {}

    def start(self):
        """The SDK client and the sending thread, made for the first answer that is traced."""
        with self.lock:
            if self.client is None:
                # AskBase's settings decide what is sent. These variables could switch tracing off or log its content.
                for name in [name for name in os.environ if name.startswith("LANGFUSE_")]:
                    del os.environ[name]
                os.environ["LANGFUSE_MEDIA_UPLOAD_ENABLED"] = "false"
                # Their messages can quote a question or a reply.
                logging.getLogger("langfuse").setLevel(logging.CRITICAL + 1)
                logging.getLogger("langchain_core.callbacks.manager").addFilter(
                    lambda record: "LangchainCallbackHandler" not in str(record.args))
                from langfuse import Langfuse
                provider = TracerProvider(resource=Resource({}), sampler=ALWAYS_ON, shutdown_on_exit=False)
                client = Langfuse(
                    public_key=self.name, secret_key="unused", base_url="http://langfuse.invalid", tracer_provider=provider,
                    span_exporter=Discard(), should_export_span=lambda span: False, sample_rate=1.0, environment="default",
                    mask=mask,
                    httpx_client=httpx.Client(transport=Offline(), trust_env=False))
                provider.add_span_processor(self.recorder)
                self.sender = Sender(self.deliver)
                self.client = client
            return self.client

    @contextmanager
    def answer(self, org_id: str, *, channel: str, version: int | None, conversation: str | None = None) -> Iterator[Trace]:
        """Records the turn inside it. `conversation` groups the answers of one chat or one evaluation run."""
        stack = ExitStack()
        trace = self.open(stack, org_id, channel, version, conversation)
        try:
            yield trace
        except asyncio.CancelledError:
            trace.content = False
            trace.note(outcome="cancelled")
            raise
        except BaseException as error:
            trace.note(outcome="failed", error=safe_error_message(error))
            raise
        finally:
            self.close_trace(stack, trace)

    def open(self, stack: ExitStack, org_id, channel, version, conversation) -> Trace:
        try:
            connection = self.repository.get(org_id)
            if self.closed or connection is None or not connection.enabled:
                return Trace()
            client = self.start()
            from langfuse import propagate_attributes
            # Nothing else that uses OpenTelemetry in this process may become the parent of an answer.
            stack.callback(otel_context.detach, otel_context.attach(otel_context.Context()))
            stack.callback(keeping.reset, keeping.set(connection.include_content))
            root = stack.enter_context(client.start_as_current_observation(name=NAME, as_type="span"))
            tags = [channel, f"v{version}" if version else "draft"]
            stack.enter_context(propagate_attributes(session_id=conversation, tags=tags, trace_name=NAME))
            trace = Trace(org_id, connection.revision, connection.include_content, self.name, root.trace_id)
            self.recorder.traces[int(root.trace_id, 16)] = trace
            trace.note(channel=channel, version=tags[1])
            return trace
        except Exception as error:
            stack.close()
            logger.warning("An answer is not traced (%s)", type(error).__name__)
            return Trace()

    def close_trace(self, stack: ExitStack, trace: Trace) -> None:
        if not trace.on:
            return
        try:
            stack.close()
        except Exception as error:
            logger.warning("A trace could not be finished (%s)", type(error).__name__)
        finally:
            # A step still running in another thread ends too late to be sent.
            self.recorder.traces.pop(int(trace.trace_id, 16), None)
        if trace.spans:
            self.sender.submit(trace)

    def current(self, trace: Trace) -> tuple[LangfuseConnection, str] | None:
        """The connection as it is now, or None once anything about it changed since the answer began."""
        connection = self.repository.get(trace.org_id)
        if connection is None or not connection.enabled or connection.revision != trace.revision:
            return None
        return connection, self.providers.decrypt(connection.encrypted_secret)

    async def deliver(self, trace: Trace) -> bool:
        found = await asyncio.to_thread(self.current, trace)
        if found is None:
            return True
        connection, secret = found
        body = payload(trace, connection.public_key, self.version, content=trace.content)
        if trace.content and len(body) > MAX_BYTES:
            body = payload(trace, connection.public_key, self.version, content=False)
        url = connection.base_url + "/api/public/otel/v1/traces"
        headers = authorization(connection.public_key, secret) | {
            "Content-Type": "application/x-protobuf", "x-langfuse-sdk-name": "python",
            "x-langfuse-sdk-version": SDK_VERSION,
            "x-langfuse-public-key": connection.public_key}
        problem, reached = None, True
        try:
            async with outbound(url, None, lambda: None, headers=headers, timeout=SEND_SECONDS,
                                resolve=self.resolve) as client, client:
                status = (await client.post(url, content=body)).status_code
            if status in (401, 403):
                problem = "Langfuse refused the saved keys. Enter them again."
            elif not 200 <= status < 300:
                problem = f"Langfuse did not accept a trace (HTTP {status})."
        except ServiceError:
            problem, reached = "Langfuse could not be reached.", False
        await asyncio.to_thread(self.note, trace, problem)
        return reached

    def note(self, trace: Trace, problem: str | None) -> None:
        """Keeps the last result for the settings page: at once when it changes, otherwise once a minute."""
        revision, before, at = self.noted.get(trace.org_id, ("", None, 0.0))
        if (revision, before) == (trace.revision, problem) and monotonic() - at < NOTE_SECONDS:
            return
        self.repository.note(trace.org_id, trace.revision, problem)
        self.noted[trace.org_id] = (trace.revision, problem, monotonic())

    def close(self) -> None:
        with self.lock:
            running, self.closed = self.client is not None and not self.closed, True
        if not running:
            return
        try:
            self.sender.close(CLOSE_SECONDS)
            self.client.shutdown()
        except Exception as error:
            logger.warning("Tracing did not close cleanly (%s)", type(error).__name__)
