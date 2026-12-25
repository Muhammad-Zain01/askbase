"""WhatsApp as Meta speaks it: requests signed with the app secret, webhook bodies shaped like Meta's documentation, and a
local stand-in for the Graph API with its error envelope. No Meta account is involved."""
import hashlib
import hmac
import json
import os
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import count
from threading import Lock, Thread
from unittest.mock import patch
from urllib.parse import parse_qsl, urlsplit

from sqlalchemy import Engine, text

from app.channels.whatsapp import WhatsAppAdapter
from app.channels.whatsapp_meta import WhatsAppMetaAdapter
from app.channels.whatsapp_twilio import WhatsAppTwilioAdapter
from twilio_fixture import AUTH, FakeTwilio, NUMBER as TWILIO_NUMBER, SID

TOKEN = "EAAprivate-whatsapp-token-sentinel-one"
SECRET = "0123456789abcdef0123456789abcdef"
NUMBER_ID = "106540352242922"
ACCOUNT_ID = "102290129340398"
NUMBER = "15550783881"
OTHER_TOKEN = "EAAprivate-whatsapp-token-sentinel-two"
OTHER_SECRET = "fedcba9876543210fedcba9876543210"
OTHER_NUMBER_ID = "206540352242922"
OTHER_ACCOUNT_ID = "202290129340398"
OTHER_NUMBER = "15550783882"
ANN, ANN_ID = "16505551234", "US.13491208655302741918"
BOB, BOB_ID = "16505555678", "US.99991208655302741918"
QUESTION = "How long are returns accepted?"
PROVIDER_TEXT = "private-provider-text"


def signed(body: bytes, secret=SECRET) -> dict:
    return {"X-Hub-Signature-256": "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest(),
            "Content-Type": "application/json"}


def message(text=QUESTION, *, id="wamid.1", phone=ANN, person=ANN_ID, at=None, kind="text", **extra) -> dict:
    content = {"text": {"body": text}} if kind == "text" else {}
    return {**({"from": phone} if phone else {}), **({"from_user_id": person} if person else {}), "id": id,
            "timestamp": str(int(time.time() if at is None else at)), "type": kind, **content, **extra}


def status(id: str, state: str, *, code=None, at=None) -> dict:
    return {"id": id, "status": state, "timestamp": str(int(time.time() if at is None else at)), "recipient_id": ANN,
            **({"errors": [{"code": code, "title": PROVIDER_TEXT, "message": PROVIDER_TEXT}]} if code else {})}


def event(*messages, statuses=(), number_id=NUMBER_ID, number=NUMBER, field="messages") -> bytes:
    value = {"messaging_product": "whatsapp", "metadata": {"display_phone_number": number, "phone_number_id": number_id},
             **({"contacts": [{"profile": {"name": "Private Name"}, "wa_id": ANN, "user_id": ANN_ID}],
                 "messages": list(messages)} if messages else {}),
             **({"statuses": list(statuses)} if statuses else {})}
    return json.dumps({"object": "whatsapp_business_account",
                       "entry": [{"id": ACCOUNT_ID, "changes": [{"value": value, "field": field}]}]}).encode()


class FakeMeta:
    """The Graph API endpoints AskBase uses. `refuse` maps the last part of a path (`messages`, `register`, …) to the HTTP
    status and code it answers with."""

    def __init__(self):
        self.requests: list[tuple[str, str, dict, dict]] = []
        self.apps = {TOKEN: SECRET, OTHER_TOKEN: OTHER_SECRET}
        self.numbers = {
            NUMBER_ID: {"display_phone_number": "+1 555-078-3881", "verified_name": "Acme", "status": "CONNECTED"},
            OTHER_NUMBER_ID: {"display_phone_number": "+1 555-078-3882", "verified_name": "Other", "status": "CONNECTED"}}
        self.accounts = {ACCOUNT_ID: [NUMBER_ID], OTHER_ACCOUNT_ID: [OTHER_NUMBER_ID]}
        self.webhooks: dict[str, dict] = {}
        self.pins: dict[str, str] = {}
        self.refuse: dict[str, tuple[int, int]] = {}
        # Refuse only from this many accepted messages on.
        self.accept_messages: int | None = None
        self.verify = None
        self.ids = count(1)
        self.lock = Lock()
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def handle_one(self):
                parts = urlsplit(self.path)
                query = dict(parse_qsl(parts.query))
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length) or b"{}")
                token = self.headers.get("Authorization", "").removeprefix("Bearer ")
                status_code, reply = fake.answer(self.command, parts.path.removeprefix("/v27.0/"), query, body, token)
                encoded = json.dumps(reply).encode()
                self.send_response(status_code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)

            do_GET = do_POST = handle_one

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.thread = Thread(target=self.server.serve_forever, daemon=True)

    @staticmethod
    def error(code: int, http=400, text=PROVIDER_TEXT):
        return http, {"error": {"message": f"(#{code}) {text}", "type": "OAuthException", "code": code, "fbtrace_id": "x"}}

    def answer(self, method: str, path: str, query: dict, body: dict, token: str):
        with self.lock:
            self.requests.append((method, path, query, body))
        secret = self.apps.get(token)
        if secret is None:
            return self.error(190, 401)
        proof = hmac.new(secret.encode(), token.encode(), hashlib.sha256).hexdigest()
        if query.get("appsecret_proof") != proof:
            return self.error(100, text="Invalid appsecret_proof provided in the API argument")
        node, _, edge = path.partition("/")
        if refusal := self.refuse.get(edge):
            if edge != "messages" or "text" in body:
                if self.accept_messages:
                    self.accept_messages -= 1
                elif refusal[0] == 200:
                    return 200, {"error": {"code": refusal[1]}}
                else:
                    return self.error(refusal[1], refusal[0])
        if edge == "phone_numbers":
            return (200, {"data": [{"id": item} for item in self.accounts[node]]}) if node in self.accounts else self.error(100)
        if edge == "subscribed_apps":
            return (200, {"success": True}) if node in self.accounts else self.error(100)
        number = self.numbers.get(node)
        if number is None:
            return self.error(100)
        if edge == "register":
            if self.pins.setdefault(node, body["pin"]) != body["pin"]:
                return self.error(133005)
            number["status"] = "CONNECTED"
            return 200, {"success": True}
        if edge == "messages":
            assert body["messaging_product"] == "whatsapp"
            if "typing_indicator" in body:
                return 200, {"success": True}
            assert 0 < len(body["text"]["body"].encode("utf-16-le")) // 2 <= 4096 and bool(body.get("to")) != bool(body.get("recipient"))
            return 200, {"messaging_product": "whatsapp", "messages": [{"id": f"wamid.out.{next(self.ids)}"}]}
        if method == "POST":
            change = body["webhook_configuration"]
            if change["override_callback_uri"] and self.verify and not self.verify(change):
                return self.error(2200)
            self.webhooks.setdefault(node, {})["phone_number"] = change["override_callback_uri"]
            return 200, {"success": True}
        found = {key: value for key, value in self.webhooks.get(node, {}).items() if value}
        everything = {"id": node, **number, **({"webhook_configuration": found} if found else {})}
        return 200, {key: value for key, value in everything.items() if key == "id" or key in query["fields"].split(",")}

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_port}/v27.0"

    def posts(self, edge: str) -> list[dict]:
        return [body for method, path, _, body in self.requests if method == "POST" and path.endswith("/" + edge)]

    def sent(self) -> list[dict]:
        return [body for body in self.posts("messages") if "text" in body]

    def typed(self) -> list[dict]:
        return [body for body in self.posts("messages") if "typing_indicator" in body]

    def __enter__(self):
        self.thread.start()
        # The loopback server stands in for graph.facebook.com, so its address passes the public-address check.
        self.address = patch("app.tools.outbound.public_addresses", return_value=["127.0.0.1"])
        self.address.start()
        return self

    def __exit__(self, *exc):
        self.address.stop()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()


@contextmanager
def simulated_whatsapp(case: str):
    """The WhatsApp journey: the API reaches local stand-ins for Meta and Twilio. Its adapters are the real ones."""
    if case != "E3-N":
        yield None
        return
    with FakeMeta() as meta, FakeTwilio() as twilio:
        meta.numbers[NUMBER_ID]["status"] = "PENDING"
        meta.pins[NUMBER_ID] = "246810"
        twilio.senders[SID] = []  # The sandbox, which Twilio does not list.
        adapter = WhatsAppAdapter(WhatsAppMetaAdapter(api_url=meta.url),
                                  WhatsAppTwilioAdapter(f"{twilio.url}/2010-04-01", f"{twilio.url}/v2"))
        with patch("app.composition.channel_adapters", lambda: {"whatsapp": adapter}):
            yield meta, twilio


def check_whatsapp(engine: Engine, fakes: tuple[FakeMeta, FakeTwilio]) -> None:
    """The journey connected, registered, changed and removed one number through Meta, then connected one through Twilio."""
    meta, twilio = fakes
    assert [body["pin"] for body in meta.posts("register")] == ["111111", "246810"]
    assert meta.webhooks[NUMBER_ID]["phone_number"] == "" and not meta.sent() and not twilio.sent()
    with engine.connect() as db:
        (enabled, config, secret, state), = db.execute(text(
            "select enabled, config, secret, state from channels where kind = 'whatsapp'")).all()
        assert (db.execute(text("select count(*) from channel_deliveries")).scalar_one(),
                db.execute(text("select count(*) from visitor_exchanges")).scalar_one()) == (0, 0)
    stored = json.dumps([config, state]) + secret
    assert not enabled and (config["provider"], config["number"], config["contact"]) == ("twilio", TWILIO_NUMBER, "+16505550000")
    assert not any(hidden in stored for hidden in (TOKEN, SECRET, AUTH, "246810"))


@contextmanager
def push_whatsapp():
    """WhatsApp among the other push channels, for the API and for the worker it starts."""
    with FakeMeta() as meta, patch.dict(os.environ, ASKBASE_TEST_META=meta.url):
        yield meta


def worker_whatsapp() -> WhatsAppAdapter:
    url = os.environ["ASKBASE_TEST_META"]
    assert url.startswith("http://127.0.0.1:")
    return WhatsAppAdapter(WhatsAppMetaAdapter(api_url=url))
