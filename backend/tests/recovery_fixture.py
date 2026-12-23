"""A notes service that counts what really reaches it, and ways for a worker to die at a chosen moment.

The service is a real HTTP server on this computer, so requests from a killed worker process are counted too."""
import json
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

import httpx

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

from channel_fixture import inbound, restart_worker
from support import call, final
from test_channels import DeliveryCase
from tests.version_names import named

QUESTION = 'Add the note "Gate code 1234" to order 42.'
SECRET = "fixture-notes-secret"


class Died(SystemExit):
    """The worker process is gone. An event loop lets SystemExit out at once, even from a task in the background."""


class NotesHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def answer(self, method):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.server.requests.append((method, self.path, json.loads(body) if body else None))
        self.server.arrived.set()
        status = self.server.statuses.pop(0) if self.server.statuses else 200
        self.server.resume.wait(30)
        reply = json.dumps({"status": "Added" if method == "POST" else "Open"}).encode()
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(reply)))
            self.end_headers()
            self.wfile.write(reply)
        except OSError:
            pass  # The worker that asked is gone.

    def do_GET(self):
        self.answer("GET")

    def do_POST(self):
        self.answer("POST")


@contextmanager
def notes_service():
    with ThreadingHTTPServer(("127.0.0.1", 0), NotesHandler) as server:
        server.requests, server.statuses = [], []
        server.arrived, server.resume = threading.Event(), threading.Event()
        server.resume.set()
        server.url = f"http://127.0.0.1:{server.server_port}"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.dict("os.environ", ASKBASE_LOCAL_SERVICES=server.url):
                yield server
        finally:
            server.resume.set()
            server.shutdown()
            thread.join()


class RecoveryCase(DeliveryCase):
    """A Slack channel whose version may add a note (a write) and read an order, on two connections."""

    def setUp(self):
        super().setUp()
        self.notes = self.enterContext(notes_service())
        self.names = self.publish_tools()
        self.provider.requests.clear()

    def connect(self, base, **body):
        made = self.client.post(base + "/tools/connectors", json={"kind": "api", "shared": True, "fields": ["status"],
                                "headers": {"X-Api-Key": SECRET}, **body})
        self.assertEqual(made.status_code, 201, made.text)
        item = made.json()["connector"]
        tool, = item["tools"]
        self.client.patch(f"{base}/tools/connectors/{item['id']}", json={
            "name": tool["name"], "revision": item["revision"], "enabled": True}).raise_for_status()
        return item["id"], tool["name"], tool["model_name"]

    def publish_tools(self, org_id=None):
        base = self.base_of(org_id or self.org_id)
        note = self.connect(base, name="Notes", url=self.notes.url + "/orders/{number}/notes", method="POST",
                            description="Add a note to an order", body=["title"],
                            parameters={"number": "integer", "title": "string"})
        order = self.connect(base, name="Orders", url=self.notes.url + "/orders", method="GET",
                             description="Read the status of an order", query=["number"],
                             parameters={"number": "integer"}, sample={"number": 1})
        self.notes.requests.clear()
        self.notes.arrived.clear()
        made = self.client.post(base + "/versions", json={**named(), "tools": {"knowledge": True, "web": [], "operations": [
            {"connector_id": identifier, "name": name} for identifier, name, _ in (note, order)]}})
        self.assertEqual(made.status_code, 201, made.text)
        return {"note": note[2], "order": order[2]}

    def add_note(self, call_id="note", title="Gate code 1234"):
        return call(self.names["note"], call_id, number=42, title=title)

    def read_order(self, call_id="order"):
        return call(self.names["order"], call_id, number=42)

    def script(self, *replies, question=QUESTION):
        """The model's replies, by how many tool results it has read."""
        self.provider.scripts[question] = list(replies)

    def message(self, external_id="E1", question=QUESTION, **options):
        self.clear_rate_limits()
        delivery_id = self.receive(inbound(external_id, text=question, **options))
        self.assertIsNotNone(delivery_id)
        return delivery_id

    def crash(self, delivery_id, org_id=None):
        """Answers the message with a worker that dies on the way, as the active patch says."""
        with self.assertRaises(Died):
            self.run_delivery(delivery_id, org_id)
        self.assertEqual(self.status(delivery_id)[0], "answering")

    def restart(self, *delivery_ids, org_id=None):
        """A new worker starts and answers what it recovered."""
        restart_worker(self.deliveries, org_id or self.org_id)
        for delivery_id in delivery_ids:
            self.run_delivery(delivery_id, org_id)

    def status(self, delivery_id):
        return self.query("select status, attempts from channel_deliveries where id = %s", delivery_id)[0]

    def writes(self):
        return [body for method, _, body in self.notes.requests if method == "POST"]

    def records(self):
        return [status for status, in self.query("select status from tool_writes order by created_at")]

    @property
    def replies(self):
        return [text for _, _, text in self.fake.sent]

    def chat_calls(self):
        return sum(path.endswith("/chat/completions") for path, _ in self.provider.requests)


@contextmanager
def dies_after(owner, name, times=1, before=False):
    """The process dies once `owner.name` has run this many times, or right before that run. Later calls behave."""
    original, seen = getattr(owner, name), [0]

    async def replaced(*args, **kwargs):
        seen[0] += 1
        if before and seen[0] == times:
            raise Died()
        result = await original(*args, **kwargs)
        if seen[0] == times:
            raise Died()
        return result

    with patch.object(owner, name, replaced):
        yield seen


def dies_after_sending(times=1):
    """The request reached the service and the process died before it read the answer."""
    return dies_after(httpx.AsyncHTTPTransport, "handle_async_request", times)


@contextmanager
def dies_at_save(number, before):
    """The process dies right before or right after it saves progress for the given time. Yields the count of saves."""
    seen, patches = [0], []
    for name in ("aput", "aput_writes"):
        async def save(*args, original=getattr(AsyncPostgresSaver, name), **kwargs):
            seen[0] += 1
            mine = seen[0]
            if mine == number and before or number and mine > number:
                raise Died()
            result = await original(*args, **kwargs)
            if mine == number:
                raise Died()
            return result

        patches.append(patch.object(AsyncPostgresSaver, name, save))
    with patches[0], patches[1]:
        yield seen


__all__ = ["Died", "dies_at_save", "QUESTION", "RecoveryCase", "SECRET", "call", "dies_after", "dies_after_sending", "final", "notes_service"]
