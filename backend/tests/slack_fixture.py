"""Slack as it speaks on the wire: requests signed with the real v0 scheme, event payloads shaped like Slack's
documentation, and a local stand-in for the Web API. No Slack workspace is involved."""
import json
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock, Thread
from unittest.mock import patch

from app.channels.slack import SlackAdapter, sign
from sqlalchemy import Engine, text

SIGNING_SECRET = "8f742231b10e8888abcd99yyyzzz85a5"
BOT_TOKEN = "xoxb-private-bot-sentinel"
BOT_USER = "UBOT12345"
ALLOWED = "U01ALLOWED"
SECOND = "U02ALLOWED"
STRANGER = "U09STRANGER"


def signed(body: bytes, *, secret=SIGNING_SECRET, at=None, retry=None) -> dict:
    stamp = str(int(time.time()) if at is None else at)
    headers = {"X-Slack-Request-Timestamp": stamp, "X-Slack-Signature": sign(secret, stamp, body),
               "Content-Type": "application/json"}
    if retry is not None:
        headers["X-Slack-Retry-Num"] = str(retry)
        headers["X-Slack-Retry-Reason"] = "http_timeout"
    return headers


def verification(challenge="3eZbrw1aBm2rZgRNFdxV2595E9CY3gmdALWMmHkvFXO7tYXAYM8P") -> bytes:
    return json.dumps({"token": "Jhj5dZrVaK7ZwHHjRyZWjbDl", "challenge": challenge, "type": "url_verification"}).encode()


def callback(event: dict, event_id="Ev0001") -> bytes:
    return json.dumps({
        "token": "legacy-token", "team_id": "T0001", "api_app_id": "A0001", "event": event, "type": "event_callback",
        "event_id": event_id, "event_time": 1700000000,
        "authorizations": [{"enterprise_id": None, "team_id": "T0001", "user_id": BOT_USER, "is_bot": True,
                            "is_enterprise_install": False}],
    }).encode()


def direct_message(text="How long are returns accepted?", *, user=ALLOWED, channel="D0001", ts="1700000000.000100", **extra):
    return {"type": "message", "channel": channel, "channel_type": "im", "user": user, "text": text, "ts": ts,
            "event_ts": ts, **extra}


def mention(text="How long are returns accepted?", *, user=ALLOWED, channel="C0001", ts="1700000000.000200", **extra):
    return {"type": "app_mention", "channel": channel, "user": user, "text": f"<@{BOT_USER}> {text}", "ts": ts,
            "event_ts": ts, **extra}


class FakeSlack:
    """The two Web API methods AskBase uses. `valid` is the set of bot tokens Slack still accepts; `refuse` makes
    chat.postMessage answer with an error code."""

    def __init__(self):
        self.requests: list[tuple[str, str, dict]] = []
        self.valid = {BOT_TOKEN}
        self.refuse: str | None = None
        self.lock = Lock()
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
                token = self.headers.get("Authorization", "").removeprefix("Bearer ")
                with fake.lock:
                    fake.requests.append((self.path, token, body))
                if token not in fake.valid:
                    reply = {"ok": False, "error": "token_revoked"}
                elif self.path.endswith("/auth.test"):
                    reply = {"ok": True, "url": "https://acme.slack.com/", "team": "Acme Workspace", "user": "askbase",
                             "team_id": "T0001", "user_id": BOT_USER, "bot_id": "B0001"}
                elif fake.refuse:
                    reply = {"ok": False, "error": fake.refuse}
                else:
                    reply = {"ok": True, "channel": body.get("channel"), "ts": "1700000001.000100"}
                encoded = json.dumps(reply).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = Thread(target=self.server.serve_forever, daemon=True)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_port}/api"

    def posts(self) -> list[dict]:
        return [body for path, _, body in self.requests if path.endswith("/chat.postMessage")]

    def __enter__(self):
        self.thread.start()
        # The loopback server stands in for slack.com, so its address passes the public-address check.
        self.address = patch("app.tools.outbound.public_addresses", return_value=["127.0.0.1"])
        self.address.start()
        return self

    def __exit__(self, *exc):
        self.address.stop()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()


JOURNEY_TOKEN = "xoxb-journey-token"


@contextmanager
def simulated_slack(case: str):
    """The Slack journey: the API reaches a local stand-in for Slack's Web API. Its adapter is the real one."""
    if case != "E3-E":
        yield None
        return
    with FakeSlack() as fake:
        fake.valid = {JOURNEY_TOKEN}
        with patch("app.composition.channel_adapters", lambda: {"slack": SlackAdapter(api_url=fake.url)}):
            yield fake


def check_slack(engine: Engine, fake: FakeSlack) -> None:
    """The journey tested a good token, then a revoked one, and never sent a reply."""
    assert [(path, token) for path, token, _ in fake.requests] == [
        ("/api/auth.test", JOURNEY_TOKEN), ("/api/auth.test", JOURNEY_TOKEN), ("/api/auth.test", "xoxb-journey-revoked")]
    with engine.connect() as db:
        (enabled, config, secret, state), = db.execute(text(
            "select enabled, config, secret, state from channels where kind = 'slack'")).all()
        assert (db.execute(text("select count(*) from channel_deliveries")).scalar_one(),
                db.execute(text("select count(*) from visitor_exchanges")).scalar_one()) == (0, 0)
    assert enabled is True and config == {"allowed_users": ["U01ALLOWED", "U02ALLOWED"]}
    assert state["last_error"].startswith("Slack rejected the bot token")
    assert "journey" not in secret and "xoxb" not in secret
