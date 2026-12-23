import json
import os
import re
import threading
import unittest
from dataclasses import replace
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import psycopg
from fastapi.testclient import TestClient
from qdrant_client import QdrantClient
from redis import Redis

from tests.postgres import test_schema
from app.application import create_app
from app.composition import ApiServices
from app.core.config import EMBEDDING_MODELS, Settings
from app.core.providers import PROVIDERS
from app.dependencies import SESSION_COOKIE

QDRANT_URL = os.environ.get("TEST_QDRANT_URL", "http://127.0.0.1:6333")
REDIS_URL = os.environ.get("TEST_REDIS_URL", "redis://127.0.0.1:6380/15")
OWNER_EMAIL = "olive@example.com"
PASSWORD = "correct horse battery"


def org_setup(name, **settings):
    return {"name": name, "settings": {"provider": "openrouter", "api_key": "test-only",
            "chat_model": PROVIDERS["openrouter"].default_model, **settings}}


def agent_message(messages, scripts):
    """Script the model side of tool calls while exercising the real agent and retriever."""
    start = max(i for i, message in enumerate(messages) if message["role"] == "user")
    question = messages[start]["content"]
    results = [m for m in messages[start:] if m["role"] == "tool"]
    if question in scripts:
        return scripts[question][len(results)]
    if question == "How many days from 2026-01-01 to 2026-01-08?":
        if not results:
            return call("day_count", start="2026-01-01", end="2026-01-08")
        evidence = json.loads(results[-1]["content"])
        for passage in evidence:
            if passage["text"] == "2026-01-08 minus 2026-01-01 is 7 calendar days.":
                return final(f"Seven days. [{passage['id']}]", [passage["id"]])
        return final("No evidence.", [], "insufficient_information")
    if question == "Unsupported fact?":
        return final("Invented [1]", [1])
    if question in ("Hi", "Hello", "Thanks"):
        return final("Hello! How can I help with your documents?", [], "conversation")
    if not results:
        return call("retrieve_knowledge", query=question)
    if question == "How long are returns accepted?":
        passages = json.loads(results[-1]["content"])
        for passage in passages:
            for days in (30, 45):
                if f"Returns are accepted within {days} days." in passage["text"]:
                    return final(f"{days} days. [{passage['id']}]", [passage["id"]])
        return final("No evidence.", [], "insufficient_information")
    if question == "Invalid JSON?":
        return {"role": "assistant", "content": "broken"}
    if question == "Invalid citation?":
        return final("Wrong. [99]", [99])
    if question in ("Anything?", "Unknown?") or results[-1]["content"] == "[]":
        return final("No evidence.", [], "insufficient_information")
    return final("30 days. [1]", [1])


def final(answer, ids, kind="answer"):
    return {"role": "assistant", "content": json.dumps({"kind": kind, "answer": answer, "citation_ids": ids})}


def call(name, call_id="call_1", /, **arguments):
    return {"role": "assistant", "content": None, "tool_calls": [
        {"id": call_id, "type": "function", "function": {"name": name, "arguments": json.dumps(arguments)}}]}


def embedding(text: str, dimensions: int) -> list[float]:
    """Stable word overlap for ranking fixtures, independent of Python's randomized hash."""
    vector = [0.0] * dimensions
    for word in re.findall(r"\w+", text.casefold()) or [""]:
        index = int.from_bytes(sha256(word.encode()).digest()[:4], "big") % dimensions
        vector[index] += 1.0
    return vector


class ProviderHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path not in ("/api/v1/key", "/api/v1/models"):
            self.send_error(404)
            return
        key = self.headers.get("x-api-key") or self.headers.get("x-goog-api-key") or self.headers.get("Authorization", "")
        self.send_response(401 if key.endswith("rejected") else 200)
        self.end_headers()

    def do_POST(self):
        from native_fixture import native_post
        if native_post(self):
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append((self.path, body))
        self.server.credentials.append(self.headers.get("Authorization"))
        if getattr(self.server, "throttle_once", False):
            self.server.throttle_once = False
            self.send_response(429)
            self.send_header("Retry-After-Ms", "1")
            self.end_headers()
            return
        reject = self.path.endswith("/embeddings") and getattr(self.server, "fail_embedding", False)
        if self.path.endswith("/chat/completions"):
            reject = body["messages"][-1]["content"] == "Reject this request"
        if reject or body.get("model") == "test/missing-model":
            status = 401 if reject else 404
            message = "private-provider-sentinel" if reject else "No endpoints found"
            self.server.fail_embedding = False
            encoded = json.dumps({"error": {"message": message, "code": status}}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(encoded)))
            self.end_headers()
            self.wfile.write(encoded)
            return
        if self.path.endswith("/embeddings"):
            model = body["model"]
            dimensions = EMBEDDING_MODELS[model if "/" in model else "openai/" + model]
            result = {
                "object": "list", "model": model,
                "data": [
                    {"index": i, "object": "embedding", "embedding": embedding(text, dimensions)}
                    for i, text in enumerate(body["input"])
                ],
                "usage": {"prompt_tokens": 10, "total_tokens": 10},
            }
        else:
            structured = getattr(self.server, "structured", None)
            if structured and not any(t["function"]["name"] == "retrieve_knowledge" for t in body.get("tools", [])):
                message = structured(body)
            else:
                message = agent_message(body["messages"], self.server.scripts)
            result = {
                "id": "test", "object": "chat.completion", "created": 1, "model": body["model"],
                "choices": [{"index": 0, "finish_reason": "tool_calls" if message.get("tool_calls") else "stop",
                             "message": message}],
                "usage": getattr(self.server, "chat_usage", {
                    "prompt_tokens": 50, "completion_tokens": 10, "total_tokens": 60,
                }),
            }
        encoded = json.dumps(result).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


class AppTestCase(unittest.TestCase):
    """The API against a local fake model provider and a real Qdrant, with one organization ready to use.

    Only the external model calls are faked. Storage, tenancy and the vector layer are the real ones, and every
    collection a test creates is removed afterwards.
    """

    @classmethod
    def setUpClass(cls):
        cls.provider = ThreadingHTTPServer(("127.0.0.1", 0), ProviderHandler)
        cls.thread = threading.Thread(target=cls.provider.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.provider.shutdown()
        cls.provider.server_close()
        cls.thread.join()

    def setUp(self):
        self.provider.scripts = {}
        self.provider.requests = []
        self.provider.credentials = []
        self.storage = TemporaryDirectory()
        self.addCleanup(self.storage.cleanup)
        url = f"http://127.0.0.1:{self.provider.server_port}/api/v1"
        self.enterContext(patch.dict(PROVIDERS, {key: replace(provider, url=url) for key, provider in PROVIDERS.items()}))
        self.engine = self.enterContext(test_schema())
        self.settings = Settings(
            database_url=self.engine.url.set(drivername="postgresql").render_as_string(hide_password=False),
            data_dir=Path(self.storage.name),
            qdrant_url=QDRANT_URL,
            redis_url=REDIS_URL,
            login_rate_limit=1000,
        )
        self.addCleanup(self.clear_rate_limits)
        self.db = QdrantClient(url=QDRANT_URL, check_compatibility=False)
        self.addCleanup(self.db.close)
        self.publish_ingestion = self.enterContext(patch("app.composition.publish_ingestion"))
        self.publish_delivery = self.enterContext(patch("app.composition.publish_delivery"))
        self.app = create_app(self.settings)
        self.client = TestClient(self.app)
        self.client.__enter__()
        self.api: ApiServices = self.client.app_state["services"]
        self.services = self.api.shared
        self.addCleanup(self.drop_collections)
        self.addCleanup(self.client.__exit__, None, None, None)
        self.assertEqual(self.client.get("/api/v1/auth/status").json(), {"setup_required": True, "user": None})
        response = self.client.post("/api/v1/auth/register", json={"email": OWNER_EMAIL, "name": "Olive Owner",
                                                                  "password": PASSWORD, "organization": org_setup("Acme")})
        self.assertEqual(response.status_code, 201, response.text)
        self.org_id = self.client.get("/api/v1/orgs").json()[0]["id"]

    def channel_id(self, kind, org_id=None):
        """The id of the organization's first channel of this kind, or None while it has none."""
        listed = self.client.get(f"{self.base_of(org_id or self.org_id)}/channels")
        found = [item["id"] for item in listed.json() if item["kind"] == kind] if listed.status_code == 200 else []
        return found[0] if found else None

    def channel_url(self, kind, org_id=None):
        """The address of the organization's first channel of this kind. While it has none, the address a Slack or
        Gmail channel is connected at, which no other request accepts."""
        return f"{self.base_of(org_id or self.org_id)}/channels/{self.channel_id(kind, org_id) or kind}"

    def public_url(self, org_id=None):
        """The public address of the organization's first Web chat."""
        return f"/api/v1/public/channels/{self.channel_id('web', org_id)}"

    def share(self, enabled=True, org_id=None):
        """Turn the hosted page and response endpoint on or off together."""
        for kind in ("web", "api"):
            response = self.client.patch(self.channel_url(kind, org_id), json={"enabled": enabled})
            self.assertEqual(response.status_code, 200, response.text)

    def clear_rate_limits(self):
        redis = Redis.from_url(self.settings.redis_url)
        for key in redis.scan_iter("askbase:rate:*"):
            redis.delete(key)
        redis.close()

    def sign_in(self, client):
        """Gives another client of the same installation the signed-in browser of the main one."""
        client.cookies.set(SESSION_COOKIE, self.client.cookies.get(SESSION_COOKIE))
        return client

    def database(self):
        return psycopg.connect(self.settings.database_url)

    def drop_collections(self):
        with self.database() as records:
            org_ids = [org_id for (org_id,) in records.execute("select id from organizations")]
        for collection in self.db.get_collections().collections:
            if any(collection.name.startswith(f"org_{org_id}_") for org_id in org_ids):
                self.db.delete_collection(collection.name)

    def create_org(self, name, **settings):
        response = self.client.post("/api/v1/orgs", json=org_setup(name, **settings))
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["id"]

    def base_of(self, org_id):
        return f"/api/v1/orgs/{org_id}"

    @property
    def base(self):
        return self.base_of(self.org_id)

    @property
    def draft(self):
        return f"org_{self.org_id}_draft"

    def upload(self, name="policy.md", content=b"Returns are accepted within 30 days.", *, execute=True, org_id=None):
        org_id = org_id or self.org_id
        response = self.client.post(f"{self.base_of(org_id)}/ingest", files={"file": (name, content)})
        if execute and response.status_code == 202:
            self.services.ingestion_jobs.execute(org_id, response.json()["job_id"])
        return response


def chat_frames(response):
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/event-stream")
    frames = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
    assert frames[0]["type"] == "run.started"
    assert [event["sequence"] for event in frames] == list(range(1, len(frames) + 1))
    return frames


def chat_result(response):
    frames = chat_frames(response)
    assert frames[-1]["type"] == "run.completed", frames[-1]
    assert frames[-2]["type"] == "message.completed"
    text, meta = frames[-1]["content"]
    assert meta["name"] == "askbase.answer"
    return dict(meta["data"], answer=text["text"])
