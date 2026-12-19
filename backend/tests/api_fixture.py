"""A Custom API as AskBase sees it: an in-process HTTPS server behind the real pinned transport. The address check,
redirect rule, size cap and header handling in `app/tools/outbound.py` run for real. Only the wire is replaced, so no
test reaches a network, and every request that would have been sent is recorded here."""
import json
from contextlib import contextmanager
from unittest.mock import patch

import httpx
from pydantic import SecretStr

from app.schemas.connectors import ApiInput
from app.tools import remote

PUBLIC = "93.184.216.34"
KEY = "fixture-header-secret"
TOKEN = "fixture-bearer-secret"
PATH = "https://orders.example.org/orders/{number}/notes"


class FakeApi:
    """Answers each request from `replies` in order, then with `default`. A reply is a response or an exception."""

    def __init__(self, default=None):
        self.requests: list[httpx.Request] = []
        self.replies: list = []
        self.default = default or httpx.Response(200, json={"status": "Open", "private": "excluded"})

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        reply = self.replies.pop(0) if self.replies else self.default
        if isinstance(reply, Exception):
            raise reply
        return reply

    def where(self, index: int = -1) -> str:
        """The URL a request was meant for. It travels to the checked address with the host name in its Host header."""
        request = self.requests[index]
        return f"https://{request.headers['host']}{request.url.raw_path.decode()}"

    @property
    def methods(self) -> list[str]:
        return [request.method for request in self.requests]

    def body(self, index: int = -1):
        return json.loads(self.requests[index].content)

    @contextmanager
    def serving(self, addresses=None):
        """The server answers on a public address, unless `addresses` says what each lookup returns."""
        lookup = {"return_value": [PUBLIC]} if addresses is None else {"side_effect": addresses}
        with (
            patch("app.tools.outbound.public_addresses", **lookup),
            patch("app.tools.outbound.httpx.AsyncHTTPTransport", side_effect=lambda **_: httpx.MockTransport(self)),
        ):
            yield self


def api_input(**changes) -> ApiInput:
    """A POST that adds a note to an order: the number in the path, the title and priority in the JSON body."""
    data = {
        "kind": "api", "name": "Orders", "url": PATH, "method": "POST", "shared": True,
        "description": "Add a note to an order", "fields": ["status"],
        "parameters": {"number": "integer", "title": "string", "priority": "integer"}, "body": ["title", "priority"],
        "headers": {"X-Api-Key": SecretStr(KEY), "Authorization": SecretStr("Bearer " + TOKEN)},
        **changes,
    }
    return ApiInput.model_validate(data)


def saved(**changes) -> tuple[dict, dict]:
    """What a call needs: the saved definition of that connection and its secret headers."""
    body = api_input(**changes)
    (definition,) = remote.api_definition(body).values()
    return definition, {name: secret.get_secret_value() for name, secret in body.headers.items()}
