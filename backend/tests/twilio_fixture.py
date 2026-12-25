"""WhatsApp as Twilio speaks it: signed form bodies, and a local stand-in for its two APIs. No Twilio account is involved."""
import base64
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import count
from threading import Lock, Thread
from unittest.mock import patch
from urllib.parse import parse_qsl, urlencode, urlsplit

from app.channels.whatsapp_twilio import sign

SID, AUTH = "AC" + "a" * 32, "0a1b2c3d4e5f60718293a4b5c6d7e8f9"
OTHER_SID, OTHER_AUTH = "AC" + "b" * 32, "9f8e7d6c5b4a39281706f5e4d3c2b1a0"
NUMBER, OTHER_NUMBER = "+14155238886", "+14155238887"
ANN, BOB = "+16505551234", "+16505555678"
QUESTION = "How long are returns accepted?"
PROVIDER_TEXT = "private-provider-text"


def message(text=QUESTION, *, id="SM1", sender=ANN, number=NUMBER, account=SID, **extra) -> dict:
    return {"MessageSid": id, "AccountSid": account, "From": f"whatsapp:{sender}", "To": f"whatsapp:{number}", "Body": text,
            "WaId": sender.removeprefix("+"), "ProfileName": "Private Name", "NumMedia": "0", **extra}


def status(id: str, state: str, *, code=None, number=NUMBER, account=SID) -> dict:
    return {"MessageSid": id, "MessageStatus": state, "AccountSid": account, "From": f"whatsapp:{number}", "To": f"whatsapp:{ANN}",
            **({"ErrorCode": str(code)} if code else {})}


def signed(form: dict, url: str, auth=AUTH) -> tuple[bytes, dict]:
    return urlencode(form).encode(), {"X-Twilio-Signature": sign(auth, url, list(form.items())),
                                      "Content-Type": "application/x-www-form-urlencoded"}


class FakeTwilio:
    """The endpoints AskBase uses. `refuse` is the HTTP status and code that sending answers with."""

    def __init__(self):
        self.requests: list[tuple[str, str, dict]] = []
        self.accounts = {SID: AUTH, OTHER_SID: OTHER_AUTH}
        self.senders = {SID: [{"sid": "XE" + "1" * 32, "sender_id": f"whatsapp:{NUMBER}", "status": "ONLINE", "profile": {"name": "Acme"},
                               "webhook": {"callback_url": None, "callback_method": None, "fallback_url": "https://fallback.example.com"}}],
                        OTHER_SID: [{"sid": "XE" + "2" * 32, "sender_id": f"whatsapp:{OTHER_NUMBER}", "profile": None, "webhook": None}]}
        self.refuse: tuple[int, int] | None = None
        self.ids, self.lock = count(1), Lock()
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def handle_one(self):
                parts, length = urlsplit(self.path), int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(length).decode()
                body = json.loads(raw) if "json" in self.headers.get("Content-Type", "") else dict(parse_qsl(raw))
                sid, _, auth = base64.b64decode(self.headers["Authorization"].removeprefix("Basic ")).decode().partition(":")
                code, reply = fake.answer(self.command, parts.path, dict(parse_qsl(parts.query)), body, sid, auth)
                encoded = json.dumps(reply).encode()
                self.send_response(code)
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
    def error(http: int, code: int):
        return http, {"code": code, "message": PROVIDER_TEXT, "status": http}

    def answer(self, method: str, path: str, query: dict, body: dict, sid: str, auth: str):
        with self.lock:
            self.requests.append((method, path, body))
        if self.accounts.get(sid) != auth:
            return self.error(401, 20003)
        if path == f"/2010-04-01/Accounts/{sid}.json":
            return 200, {"sid": sid, "friendly_name": "Private", "status": "active"}
        if path == f"/2010-04-01/Accounts/{sid}/Messages.json":
            assert 0 < len(body["Body"].encode("utf-16-le")) // 2 <= 1600 and body["To"].startswith("whatsapp:")
            return self.error(*self.refuse) if self.refuse else (201, {"sid": f"SMout{next(self.ids)}", "status": "queued"})
        if path == "/v2/Channels/Senders" and query.get("Channel") == "whatsapp":
            return 200, {"meta": {"key": "senders"}, "senders": self.senders[sid]}
        found = next((item for item in self.senders[sid] if path == f"/v2/Channels/Senders/{item['sid']}"), None)
        if method != "POST" or found is None:
            return self.error(404, 20404)
        found["webhook"] = body["webhook"]  # What is left out is gone, the stricter of the two ways Twilio may behave.
        return 202, found

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_port}"

    def sent(self) -> list[dict]:
        return [body for method, path, body in self.requests if path.endswith("/Messages.json")]

    def __enter__(self):
        self.thread.start()
        self.address = patch("app.tools.outbound.public_addresses", return_value=["127.0.0.1"])
        self.address.start()
        return self

    def __exit__(self, *exc):
        self.address.stop()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
