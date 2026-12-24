"""Telegram as it speaks on the wire: a local stand-in for the Bot API with its real update queue rules (an offset
confirms what is before it, a negative one reads from the end) and error statuses. No Telegram account is involved."""
import json
import os
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Condition, Thread
from unittest.mock import patch

from sqlalchemy import Engine, text

from app.channels.telegram import TelegramAdapter

TOKEN = "123456789:private-telegram-token-sentinel-aaaa"
BOT_ID = 123456789
OTHER_TOKEN = "987654321:private-telegram-token-sentinel-bbbb"
OTHER_ID = 987654321
ANN = 5001
BOB = 5002
DESCRIPTIONS = {400: "Bad Request: private-provider-text", 401: "Unauthorized", 403: "Forbidden: bot was blocked by the user",
                404: "Not Found", 409: "Conflict: terminated by other getUpdates request", 429: "Too Many Requests: retry after 7",
                500: "Internal Server Error"}


class FakeTelegram:
    """The Bot API methods AskBase uses, for any number of bots. `refuse` maps a method to the status it answers with."""

    def __init__(self):
        self.requests: list[tuple[str, str, dict]] = []
        self.bots = {TOKEN: {"id": BOT_ID, "username": "Askbase_Bot", "first_name": "AskBase"},
                     OTHER_TOKEN: {"id": OTHER_ID, "username": "other_bot", "first_name": "Other"}}
        self.webhooks: dict[int, str] = {}
        self.queues: dict[int, list[dict]] = {}
        self.refuse: dict[str, int] = {}
        # Requests a token is still accepted for, before Telegram revokes it.
        self.left: dict[str, int] = {}
        # Seconds an empty getUpdates is held open. Telegram waits for as long as `timeout` asks.
        self.hold = 0.0
        self.next_update = 700
        self.next_message = 1
        self.changed = Condition()
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
                token, _, method = self.path.removeprefix("/bot").rpartition("/")
                status, result = fake.answer(token, method, body)
                reply = ({"ok": True, "result": result} if status == 200 else
                         {"ok": False, "error_code": status, "description": DESCRIPTIONS[status],
                          **({"parameters": {"retry_after": 7}} if status == 429 else {})})
                encoded = json.dumps(reply).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)

            def do_GET(self):
                """Not Telegram's: tells a journey whether AskBase has called this method with this token yet."""
                token, _, method = self.path.removeprefix("/bot").rpartition("/")
                self.send_response(204 if fake.calls(method, token) else 404)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.thread = Thread(target=self.server.serve_forever, daemon=True)

    def answer(self, token: str, method: str, body: dict):
        with self.changed:
            self.requests.append((token, method, body))
            bot = self.bots.get(token)
            if token in self.left:
                self.left[token] -= 1
                bot = bot if self.left[token] >= 0 else None
            if bot is None:
                return 401, None
            if status := self.refuse.get(method):
                return status, None
            if method == "getMe":
                return 200, {**bot, "is_bot": True}
            if method == "getWebhookInfo":
                return 200, {"url": self.webhooks.get(bot["id"], ""), "pending_update_count": 0}
            if method == "getUpdates":
                if self.webhooks.get(bot["id"]):
                    return 409, None
                return 200, self.updates(bot["id"], body)
            if method == "sendMessage":
                assert 0 < len(body["text"].encode("utf-16-le")) // 2 <= 4096 and body["text"].strip()
                return 200, {"message_id": self.message_id(), "text": body["text"]}
            return 200, True

    def updates(self, bot_id: int, body: dict) -> list[dict]:
        queue, offset = self.queues.setdefault(bot_id, []), body.get("offset", 0)
        if offset < 0:
            del queue[:offset]
        elif offset:
            queue[:] = [item for item in queue if item["update_id"] >= offset]
        if not queue and self.hold and body.get("timeout"):
            self.changed.wait(self.hold)
        return queue[:body.get("limit", 100)]

    def message_id(self) -> int:
        self.next_message += 1
        return self.next_message

    def deliver(self, text: str | None = "How long are returns accepted?", *, user=ANN, bot=BOT_ID, username="Ann_Lee",
                at=None, chat=None, key="message", **extra) -> dict:
        """A person writes to the bot."""
        with self.changed:
            message = {"message_id": self.message_id(), "date": int(time.time() if at is None else at),
                       "from": {"id": user, "is_bot": False, "first_name": "Ann", **({"username": username} if username else {})},
                       "chat": chat or {"id": user, "type": "private", "first_name": "Ann"},
                       **({"text": text} if text is not None else {}), **extra}
            update = {"update_id": self.next_update, key: message}
            self.next_update += 1
            self.queues.setdefault(bot, []).append(update)
            self.changed.notify_all()
        return update

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_port}"

    def calls(self, method: str, token: str | None = None) -> list[dict]:
        return [body for used, name, body in self.requests if name == method and token in (None, used)]

    def __enter__(self):
        self.thread.start()
        # The loopback server stands in for api.telegram.org, so its address passes the public-address check.
        self.address = patch("app.tools.outbound.public_addresses", return_value=["127.0.0.1"])
        self.address.start()
        return self

    def __exit__(self, *exc):
        self.address.stop()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()


JOURNEY_TOKEN = "123456789:journey-telegram-token-first-aaaa"
RENEWED_TOKEN = "123456789:journey-telegram-token-second-bbb"
FOREIGN_TOKEN = "555555555:journey-telegram-token-foreign-cc"
REVOKED_TOKEN = "777777777:journey-telegram-token-revoked-dd"


@contextmanager
def telegram_worker():
    """In the worker process: the same local Bot API, so a check can never reach Telegram."""
    url = os.environ["ASKBASE_TEST_TELEGRAM"]
    assert url.startswith("http://127.0.0.1:")
    with (patch("app.composition.channel_adapters", lambda: {"telegram": TelegramAdapter(api_url=url)}),
          patch("app.tools.outbound.public_addresses", return_value=["127.0.0.1"])):
        yield


@contextmanager
def simulated_telegram(case: str):
    """The Telegram journey: the API and the worker both reach a local Bot API. Their adapter is the real one."""
    if case != "E3-I":
        yield None
        return
    with FakeTelegram() as fake:
        fake.hold = 0.5
        fake.bots = {token: {"id": int(token.split(":")[0]), "username": name, "first_name": "Journey"} for token, name in (
            (JOURNEY_TOKEN, "journey_bot"), (RENEWED_TOKEN, "journey_bot"), (FOREIGN_TOKEN, "foreign_bot"),
            (REVOKED_TOKEN, "revoked_bot"))}
        # Connecting makes three requests. The token is refused from the next one on.
        fake.left = {REVOKED_TOKEN: 3}
        with (patch.dict(os.environ, ASKBASE_TEST_TELEGRAM=fake.url),
              patch("app.composition.channel_adapters", lambda: {"telegram": TelegramAdapter(api_url=fake.url)})):
            yield fake


def check_telegram(engine: Engine, fake: FakeTelegram) -> None:
    """The journey connected, tested, renewed and removed one bot, then connected one whose token was revoked."""
    assert not fake.calls("sendMessage") and not fake.webhooks
    assert fake.calls("getUpdates", RENEWED_TOKEN), "the worker reads with the renewed token"
    assert {method for _, method, _ in fake.requests} == {"getMe", "getWebhookInfo", "getUpdates"}
    with engine.connect() as db:
        (enabled, config, secret, state), = db.execute(text(
            "select enabled, config, secret, state from channels where kind = 'telegram'")).all()
        assert (db.execute(text("select count(*) from channel_deliveries")).scalar_one(),
                db.execute(text("select count(*) from visitor_exchanges")).scalar_one()) == (0, 0)
    assert enabled is True and config == {"bot_id": "777777777", "username": "revoked_bot", "allowed_users": ["@ann_lee", "5002"]}
    assert state["last_error"].startswith("Telegram rejected the bot token")
    assert "journey" not in secret
