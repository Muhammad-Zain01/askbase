"""Langfuse as AskBase sees it: the project behind a pair of keys, and the traces it is sent. Nothing leaves this computer."""
import base64
import json
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import NamedTuple
from unittest.mock import patch

from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import ExportTraceServiceRequest
from sqlalchemy import text

from app.schemas.observability import LangfuseInput


class Step(NamedTuple):
    pair: str
    trace: str
    id: str
    parent: str
    name: str
    attributes: dict
    resource: dict
    status: str
    events: int


def values(attributes) -> dict:
    def plain(value):
        kind = value.WhichOneof("value")
        return [plain(item) for item in value.array_value.values] if kind == "array_value" else getattr(value, kind)
    return {item.key: plain(item.value) for item in attributes}


PUBLIC, SECRET = "pk-lf-fixture", "sk-lf-fixture-secret"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body=None, **headers):
        encoded = body if isinstance(body, bytes) else json.dumps(body or {}).encode()
        self.send_response(status)
        for name, value in headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(encoded)))
        try:
            self.end_headers()
            self.wfile.write(encoded)
        except OSError:
            pass  # AskBase stopped waiting.

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        self.server.posts.append((self.path, dict(self.headers), body))
        if self.server.hold:
            self.server.hold.wait(20)
        if self.server.answer:
            return self.reply(*self.server.answer[:2])
        pair = base64.b64decode(self.headers.get("Authorization", "").removeprefix("Basic ")).decode()
        if self.server.projects.get(pair) is None:
            return self.reply(401, {"message": "private-upstream-text"})
        sent = ExportTraceServiceRequest.FromString(body)
        for resource in sent.resource_spans:
            for scope in resource.scope_spans:
                # Langfuse 3.63.0 refuses a trace whose scope names another key than the one that signs in.
                if values(scope.scope.attributes).get("public_key") != pair.split(":")[0]:
                    return self.reply(403, {"message": "different public key"})
                for span in scope.spans:
                    self.server.spans.append(Step(
                        pair, span.trace_id.hex(), span.span_id.hex(), span.parent_span_id.hex(), span.name,
                        values(span.attributes), values(resource.resource.attributes), span.status.message, len(span.events)))
        self.reply(200)

    def do_PUT(self):
        """Not Langfuse: how the browser journey, another process, makes every later reply fail."""
        self.server.answer = (json.loads(self.rfile.read(int(self.headers["Content-Length"])))["status"], {})
        self.reply(204)

    def do_GET(self):
        self.server.requests.append((self.path, self.headers.get("Authorization")))
        if self.server.answer:
            return self.reply(*self.server.answer[:2], **(self.server.answer[2] if len(self.server.answer) > 2 else {}))
        pair = base64.b64decode(self.headers.get("Authorization", "").removeprefix("Basic ")).decode()
        if self.server.projects.get(pair) is None:
            return self.reply(401, {"message": "private-upstream-text"})
        self.reply(200, {"data": [{"id": "project", "name": self.server.projects[pair]}]})


@contextmanager
def langfuse():
    """A running server. `answer` replaces the reply to every request with (status, body, headers)."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.projects = {f"{PUBLIC}:{SECRET}": "Support answers"}
    server.requests, server.answer = [], None
    server.posts, server.spans, server.hold = [], [], None
    server.url = f"http://127.0.0.1:{server.server_port}"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def check_langfuse(engine, server) -> None:
    """The browser journey: one trace without its text, one with it, one refused, and none after sending was switched off."""
    without, with_text = [step for step in server.spans if not step.parent]
    assert len(server.posts) == 3
    texts = {root.trace: str([step.attributes for step in server.spans if step.trace == root.trace]) for root in (without, with_text)}
    assert "How can I help" not in texts[without.trace] and "Hello" not in texts[without.trace]
    assert "Thanks" in texts[with_text.trace] and "How can I help" in texts[with_text.trace]
    assert SECRET.encode() not in b"".join(body for *_, body in server.posts)
    with engine.connect() as db:
        assert db.execute(text("select count(*) from langfuse_connections")).scalar_one() == 0
        assert db.execute(text("select count(*) from messages")).scalar_one() == 8


class Traced:
    """For a test case with `services` and `org_id`: connects organizations to a fake Langfuse and reads what arrived."""

    def start_langfuse(self):
        self.server = self.enterContext(langfuse())
        self.tracing, self.observability = self.services.tracing, self.services.observability
        self.observability.origins = frozenset({self.server.url})

    def trace_to(self, org_id=None, server=None, secret=SECRET, **changes):
        server = server or self.server
        with patch.object(self.observability, "test", return_value="Project"):
            return self.observability.save(org_id or self.org_id, "user", LangfuseInput(
                base_url=server.url, public_key=PUBLIC, secret_key=secret, **changes))

    def settle(self, seconds=8):
        """Waits until nothing is waiting to be sent."""
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            time.sleep(0.05)
            if self.tracing.sender is None or not (self.tracing.sender.waiting or self.tracing.sender.tasks):
                return
        self.fail("traces are still waiting")

    def roots(self, server=None):
        return [step for step in (server or self.server).spans if not step.parent]

    def root(self, server=None):
        root, = self.roots(server)
        return root

    def facts(self, root):
        start = "langfuse.observation.metadata."
        return {name.removeprefix(start): value for name, value in root.attributes.items() if name.startswith(start)}

    def sent(self):
        return b"".join(body for *_, body in self.server.posts)
