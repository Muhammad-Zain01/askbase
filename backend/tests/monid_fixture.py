"""Monid's REST API as AskBase sees it. Shapes, statuses and codes follow https://monid.ai/openapi.json and replies
recorded from its free catalog. Nothing reaches a network."""
import json
from contextlib import contextmanager
from copy import deepcopy
from unittest.mock import patch

import httpx
from sqlalchemy import Engine, text
from support import call, final

KEY = "monid_live_fixture-key"
REVIEWS = ("mapsource", "/places/reviews")
STOCK = ("tickerbox", "/quote/{symbol}")


def price(value, kind="PER_CALL", **extra):
    return {"type": kind, "amount": {"value": value, "currency": "USD"}, **extra}


def card(provider, endpoint, description, cost, **metrics):
    return {"provider": provider, "providerDisplayName": provider.title(), "endpoint": endpoint, "displayName": endpoint,
            "displayDescription": description, "price": cost, "tags": [], "categories": [], "supportedX402Networks": [],
            "score": 0.9, "metrics": {"status": "stable", **metrics}}


CATALOG = {
    REVIEWS: {
        "card": card(*REVIEWS, "Read reviews of one place.", price(0.001, "PER_RESULT"), runTimeMs={"p50": 4400, "p95": 6100}),
        "input": {"body": {"type": "object", "required": ["place"], "properties": {
            "place": {"type": "string", "description": "Name and city of the place."},
            "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 10},
            "sort": {"type": "string", "enum": ["newest", "rating"]}}}, "bodyType": "json"},
    },
    STOCK: {
        "card": card(*STOCK, "Latest price of one stock.", price(0.05)),
        "input": {"pathParams": {"type": "object", "required": ["symbol"], "properties": {"symbol": {"type": "string"}}}},
    },
}


class FakeMonid:
    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.catalog = deepcopy(CATALOG)
        self.key = KEY
        self.scopes = ["runs:*", "wallet:read"]
        self.output = {"place": "Blue Door Cafe", "reviews": [{"stars": 5, "text": "Great flat white."}]}
        # Answers given instead, by path: a response, an exception, or a function of the request.
        self.answers: dict[str, list] = {}
        self.polls = 0  # How many more questions about a run find it still going.
        self.before = lambda request: None

    def paths(self, start="/v1/"):
        return [request.url.path for request in self.requests if request.url.path.startswith(start)]

    def bodies(self, path):
        return [json.loads(request.content) for request in self.requests if request.url.path == path]

    def finished(self, provider, endpoint, status="COMPLETED", code=200, **extra):
        return {"runId": "01HRUN", "provider": provider, "endpoint": endpoint, "status": status, "output": self.output,
                "outputSizeBytes": 90, "providerResponse": {"httpStatus": code}, "cost": {"value": 0.001, "currency": "USD"}, **extra}

    def __call__(self, request):
        self.requests.append(request)
        self.before(request)
        path = request.url.path
        assert request.url.path.startswith("/v1/") and request.headers["host"] == "api.monid.ai"
        if self.answers.get(path):
            answer = self.answers[path].pop(0)
            if callable(answer) and not isinstance(answer, httpx.Response):
                answer = answer(request)
            if isinstance(answer, Exception):
                raise answer
            return answer
        if request.headers.get("authorization") != "Bearer " + self.key:
            return refusal(401, "UNAUTHENTICATED")
        if path == "/v1/auth/whoami":
            return httpx.Response(200, json={"user": {"email": "private-account@example.com"},
                                             "credential": {"kind": "api_key", "scopes": self.scopes, "fingerprint": "abc"},
                                             "identities": [], "identityProviders": []})
        body = json.loads(request.content) if request.content else {}
        if path == "/v1/discover/endpoints":
            assert body["readonly"] is True and 1 <= len(body["q"]) <= 1000
            items = [tool["card"] for tool in self.catalog.values()]
            return httpx.Response(200, json={"items": items[:body["limit"]], "total": len(items)})
        if path == "/v1/inspect":
            tool = self.catalog.get((body["provider"], body["endpoint"]))
            if not tool:
                return refusal(404, "NOT_FOUND")
            shown = tool["card"]
            return httpx.Response(200, json={
                "provider": body["provider"], "providerName": shown["providerDisplayName"], "endpoint": body["endpoint"],
                "description": shown["displayDescription"], "price": shown["price"], "metrics": shown["metrics"],
                "notes": tool.get("notes", []), "tags": [], "categories": [], "input": tool["input"]})
        if path == "/v1/run":
            assert request.headers["idempotency-key"] and request.url.params["output"] == "slice"
            run = self.finished(body["provider"], body["endpoint"])
            if self.polls:
                return httpx.Response(202, json={**run, "status": "RUNNING", "output": None})
            return httpx.Response(200, json=run)
        if path == "/v1/runs/01HRUN":
            self.polls -= 1
            going = self.polls >= 0
            run = self.finished(*REVIEWS, status="RUNNING" if going else "COMPLETED", stoppable=going)
            return httpx.Response(200, json={**run, "output": None} if going else run)
        assert path == "/v1/runs/01HRUN/stop", path
        return httpx.Response(202, json={"runId": "01HRUN", "status": "STOPPING"})


def refusal(status, code, message="private-provider-sentinel"):
    return httpx.Response(status, json={"code": status, "errorCode": code, "message": message})


def monid_answer(body):
    """The journey's model: three steps with the Monid tools, or a plain reply when it has none."""
    if not any(tool["function"]["name"] == "monid_discover" for tool in body.get("tools", [])):
        return final("I cannot look that up.", [], "conversation")
    since = body["messages"][max(n for n, message in enumerate(body["messages"]) if message["role"] == "user"):]
    provider, endpoint = REVIEWS
    return [
        call("monid_discover", "m1", query="place reviews"),
        call("monid_inspect", "m2", provider=provider, endpoint=endpoint),
        call("monid_run", "m3", provider=provider, endpoint=endpoint, input=json.dumps({"body": {"place": "Blue Door Cafe Oslo", "limit": 5}})),
        final("Visitors like the flat white. [1]", [1]),
    ][sum(message["role"] == "tool" for message in since)]


@contextmanager
def simulated_monid(case: str):
    """The Monid journey: the real client reaches this stand-in instead of the network."""
    if case != "E3-J":
        yield None
        return
    fake = FakeMonid()
    with (patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]),
          patch("app.tools.outbound.httpx.AsyncHTTPTransport", side_effect=lambda **_: httpx.MockTransport(fake))):
        yield fake


def check_monid(engine: Engine, fake: FakeMonid, requests: list) -> None:
    """One refused and one good key, then one question with one paid run. Nothing after the switch went off."""
    assert fake.paths() == ["/v1/auth/whoami"] * 2 + ["/v1/discover/endpoints", "/v1/inspect", "/v1/run"]
    sent, = fake.bodies("/v1/run")
    assert sent["maxCost"] == 0.05 and sent["input"]["body"] == {"place": "Blue Door Cafe Oslo", "limit": 5}
    with engine.connect() as db:
        assert db.execute(text("select count(*) from draft_connectors")).scalar_one() == 0
        messages = db.execute(text("select content, citations, retrieval from messages")).all()
    assert len(messages) == 4 and KEY not in str(messages) + str(requests)
