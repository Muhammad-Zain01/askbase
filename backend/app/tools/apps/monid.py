"""Monid's REST API: one key for many outside data tools. The agent finds a tool, reads its fields and runs it.

This module speaks to Monid and turns every answer into something safe to show the model. Which calls a turn may make,
and in which order, is decided in `app/tools/monid.py`."""

import asyncio
import json
import re
from time import monotonic
from uuid import uuid4

from app.core.errors import ServiceError
from app.tools.apps.errors import Notice, Refused, Unrecognized
from app.tools.outbound import Attempt

NAME = "Monid"
URL = "https://api.monid.ai"
OPERATIONS = {"research": "Monid tools"}
# On as soon as the key is saved: connecting Monid is the choice to use it.
ON = ("research",)

MAX_COST = 0.05  # US dollars, sent with every run. Monid refuses a run whose estimate is higher.
WAIT = 35.0  # Seconds one answer may wait for its runs.
RUN_WAIT = 20.0  # Seconds for one run, so a slow tool leaves time to try another.
POLL = 2.0
SLICE = {"output": "slice", "outputMaxBytes": 65536}
ACTIVE = ("READY", "RUNNING", "STOPPING")


def definitions(url: str) -> dict[str, dict]:
    return {"research": {
        "app": "monid", "version": 1, "label": OPERATIONS["research"], "group": "Data tools", "audience": "draft",
        "description": "Finds the right data tool for a question, reads its fields and runs it.",
        "parameters": {"type": "object", "properties": {}, "required": []}, "fields": [], "operation": "research",
        "request": {"method": "POST", "url": url, "query": [], "body": [], "headers": ["Authorization"]},
    }}


async def reach(send) -> dict[str, bool]:
    """Whether Monid accepts the key and lets it run tools. Nothing is run and nothing is spent."""
    try:
        reply = await send("GET", "/v1/auth/whoami")
    except Refused as refusal:
        if refusal.status in (401, 403):
            raise ServiceError(422, "Monid refused this API key. Create one in Monid under Access, API keys.") from None
        raise ServiceError(502, "Monid could not check this key. Try again shortly.") from None
    except ServiceError:
        raise ServiceError(502, "Monid could not check this key. Try again shortly.") from None
    credential = reply.get("credential") if isinstance(reply, dict) else None
    if not isinstance(credential, dict):
        raise ServiceError(502, "Monid could not check this key. Try again shortly.")
    scopes = credential.get("scopes")
    if isinstance(scopes, list) and not ({"*", "runs:*"} & {*scopes} or {"runs:create", "runs:get"} <= {*scopes}):
        raise ServiceError(422, "This Monid key cannot run tools. Create one that may create and read runs.")
    return {"tools": True}


CREDIT = "Monid needs more credit. Tell the user an administrator can add credit in Monid. Do not run another tool."
SLOW = ("This tool took too long, so AskBase stopped waiting. It may still be charged. Do not run it again. Try a faster "
        "tool that fits, or say what you could not find.")
FAILED = "This tool failed. Do not repeat it. Try another that fits, or say what you could not find."
GONE = "Monid no longer offers this tool. Choose another one."


def refused(status: int, reply) -> Exception:
    """Monid's own refusal, by status and code. Its message is never repeated."""
    code = str(reply.get("errorCode") or "") if isinstance(reply, dict) else ""
    if status == 401:
        return ServiceError(409, "Monid no longer accepts the saved key. An administrator can replace it in Settings, Integrations.")
    if status == 402 or code.startswith("WALLET"):
        return Notice(CREDIT)
    if status == 403:
        return ServiceError(409, "The saved Monid key lacks a permission. An administrator can replace it in Settings, Integrations.")
    if code == "MAX_COST_EXCEEDED":
        return Notice(f"Nothing was run. It would cost more than the ${MAX_COST:.2f} limit. Ask for fewer results or choose a cheaper tool.")
    if status == 429:
        return Notice("Monid is busy. Tell the user to try again in a minute.")
    if status in (404, 410):
        return Notice(GONE)
    if status in (400, 409, 422):
        return Notice("Monid refused this input and nothing was run. Check the fields from monid_inspect.")
    return Notice(FAILED)


# What the model reads.

def money(value) -> str:
    return "$" + f"{value:.6f}".rstrip("0").rstrip(".")


def number(value) -> float | None:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def amount(price, key) -> float:
    part = price.get(key)
    return number(part.get("value")) or 0.0 if isinstance(part, dict) else 0.0


def price_text(price) -> str:
    if not isinstance(price, dict):
        return "unknown"
    each, fee = amount(price, "amount"), amount(price, "flatFee")
    unit = str(price.get("type") or "").removeprefix("PER_").replace("_", " ").lower() or "call"
    text = "free" if not each else f"{money(each)} per {unit}"
    return f"{text} plus {money(fee)} per call" if fee else text


def too_dear(price) -> bool:
    return isinstance(price, dict) and price.get("type") == "PER_CALL" and amount(price, "amount") + amount(price, "flatFee") > MAX_COST


def health(metrics) -> dict:
    metrics = metrics if isinstance(metrics, dict) else {}
    times = metrics.get("runTimeMs")
    typical = number(times.get("p50")) if isinstance(times, dict) else None
    return {"health": str(metrics.get("status") or "unknown"), **({"typical_seconds": round(typical / 1000)} if typical else {})}


def cut(value, length: int) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= length else text[:length - 1].rstrip() + "…"


def dumps(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def cards(items: list, limit: int) -> tuple[list[dict], set[tuple[str, str]]]:
    """The tools worth offering: within the cost limit, and usually done while an answer waits."""
    rows, found = [], set()
    for item in items:
        provider, endpoint = (item.get("provider"), item.get("endpoint")) if isinstance(item, dict) else (None, None)
        if not isinstance(provider, str) or not isinstance(endpoint, str) or too_dear(item.get("price")):
            continue
        state = health(item.get("metrics"))
        if state["health"] == "outage" or state.get("typical_seconds", 0) > RUN_WAIT:
            continue
        row = {"provider": provider, "endpoint": endpoint,
               "description": cut(item.get("displayDescription") or item.get("description"), 200),
               "price": price_text(item.get("price")), **state}
        others = [{"endpoint": other["endpoint"], "price": price_text(other.get("price")), "limits": cut(other.get("limits"), 80)}
                  for other in item.get("alternatives") or []
                  if isinstance(other, dict) and isinstance(other.get("endpoint"), str) and not too_dear(other.get("price"))][:2]
        if others:
            row["same_tool_at_another_price"] = others
        if len(dumps([*rows, row]).encode()) > limit:
            break
        rows.append(row)
        found.update((provider, endpoint) for endpoint in (endpoint, *(other["endpoint"] for other in others)))
    return rows, found


KEPT = ("type", "enum", "const", "default", "minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "format")


def outline(schema, words: int, *, optional: int | None = None):
    """A JSON schema with only what helps to fill it in. `words` caps each description, `optional` the optional fields."""
    if not isinstance(schema, dict):
        return schema
    kept = {key: schema[key] for key in KEPT if key in schema}
    if isinstance(kept.get("enum"), list) and len(kept["enum"]) > 20:
        kept["enum"] = [*kept["enum"][:20], "…"]
    if words and schema.get("description"):
        kept["description"] = cut(schema["description"], words)
    required = schema.get("required") if isinstance(schema.get("required"), list) else []
    if required:
        kept["required"] = required
    if isinstance(fields := schema.get("properties"), dict):
        names = [name for name in fields if name in required]
        rest = [name for name in fields if name not in required]
        shown = names + (rest if optional is None else rest[:optional])
        kept["properties"] = {name: outline(fields[name], words, optional=optional) for name in shown}
        if len(shown) < len(fields):
            kept["more_optional_fields"] = len(fields) - len(shown)
    if "items" in schema:
        kept["items"] = outline(schema["items"], words, optional=optional)
    for key in ("anyOf", "oneOf", "allOf"):
        if isinstance(schema.get(key), list):
            kept[key] = [outline(part, words, optional=optional) for part in schema[key][:5]]
    return kept


def described(reply: dict, limit: int) -> str:
    """One tool's fields, shortened until they fit. Required fields are the last to go."""
    notes = [cut(note, 200) for note in reply.get("notes") or [] if isinstance(note, str)][:2]
    fields = reply["input"]
    for words, optional in ((160, None), (80, None), (40, None), (40, 12), (0, 12), (0, 4), (0, 0)):
        text = dumps({
            "provider": reply["provider"], "endpoint": reply["endpoint"], "description": cut(reply.get("description"), 300),
            "price": price_text(reply.get("price")), **health(reply.get("metrics")), **({"notes": notes} if words else {}),
            "input": {place: outline(fields[place], words, optional=optional) for place in PLACES if place in fields},
        })
        if len(text.encode()) <= limit:
            return text
    raise Notice("This tool has too many fields to use here. Choose another one.")


# What the model sends.

PLACES = ("body", "queryParams", "pathParams")
TYPES = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "array": list, "object": dict, "null": type(None)}


def fits(kind, value) -> bool:
    expected = TYPES.get(kind)
    if expected is None:
        return True
    if isinstance(value, bool):
        return kind == "boolean"
    return isinstance(value, expected) or (kind == "integer" and isinstance(value, float) and value.is_integer())


def mistake(schema, value, name: str) -> str | None:
    """The first thing wrong with a value, in words the model can act on. Monid checks everything again, so a rule this
    does not know is left to it."""
    if not isinstance(schema, dict):
        return None
    kinds = schema.get("type")
    kinds = [kinds] if isinstance(kinds, str) else kinds if isinstance(kinds, list) else []
    if kinds and not any(fits(kind, value) for kind in kinds):
        return f"{name} must be of type {' or '.join(map(str, kinds))}."
    if isinstance(options := schema.get("enum"), list) and value not in options:
        return f"{name} must be one of {cut(', '.join(map(str, options)), 300)}."
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        low, high = number(schema.get("minimum")), number(schema.get("maximum"))
        if (low is not None and value < low) or (high is not None and value > high):
            return f"{name} must be {'at least ' + str(schema['minimum']) if low is not None and value < low else 'at most ' + str(schema['maximum'])}."
    if isinstance(value, list):
        for index, item in enumerate(value):
            if problem := mistake(schema.get("items"), item, f"{name}[{index}]"):
                return problem
    if isinstance(value, dict):
        fields = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}
        required = schema.get("required") if isinstance(schema.get("required"), list) else []
        if absent := [str(key) for key in required if key not in value]:
            return f"{name} needs {', '.join(absent)}."
        if fields and not schema.get("additionalProperties") and not schema.get("patternProperties"):
            if unknown := [key for key in value if key not in fields]:
                return f"{name} has no field {', '.join(unknown)}."
        for key, item in value.items():
            if problem := mistake(fields.get(key), item, f"{name}.{key}"):
                return problem
    return None


def parsed(text: str, fields: dict) -> dict:
    """The input of a run, checked against the fields Monid gave for this tool."""
    try:
        given = json.loads(text or "{}")
    except ValueError:
        given = None
    if not isinstance(given, dict) or not all(isinstance(value, dict) for value in given.values()):
        raise Notice('Nothing was run. input must be JSON such as {"queryParams":{"name":"value"}}, with the places from monid_inspect.')
    if unknown := [place for place in given if place not in PLACES or (place not in fields and given[place])]:
        raise Notice(f"Nothing was run. This tool takes no {', '.join(unknown)}.")
    given = {place: value for place, value in given.items() if place in fields}
    for place in PLACES:
        if place in fields and (problem := mistake(fields[place], given.get(place, {}), place)):
            raise Notice(f"Nothing was run. {problem}")
    return given


# The three requests. `send` returns the status and the JSON reply of one request to Monid.

async def discover(send, query: str, limit: int) -> tuple[str, set[tuple[str, str]]]:
    status, reply = await send("POST", "/v1/discover/endpoints", "discover", body={"q": query, "limit": 8, "readonly": True})
    if status >= 400:
        raise refused(status, reply)
    items = reply.get("items") if isinstance(reply, dict) else None
    if not isinstance(items, list):
        raise Unrecognized()
    rows, found = cards(items, limit)
    return dumps(rows) if rows else "No tool fits. Try one other short search, or say what you could not find.", found


async def inspect(send, provider: str, endpoint: str, limit: int) -> tuple[str, dict]:
    """What the model reads about a tool, and the full schema its input is checked against."""
    status, reply = await send("POST", "/v1/inspect", "inspect", body={"provider": provider, "endpoint": endpoint})
    if status >= 400:
        raise refused(status, reply)
    if not isinstance(reply, dict) or reply.get("provider") != provider or reply.get("endpoint") != endpoint:
        raise Unrecognized()
    fields = reply.get("input") if isinstance(reply.get("input"), dict) else {}
    fields = {place: fields[place] for place in PLACES if isinstance(fields.get(place), dict)}
    return described({**reply, "input": fields}, limit), fields


async def run(send, provider: str, endpoint: str, given: dict, wait: float):
    """One paid run, sent once. A run that is still going is polled until `wait` is over and then stopped."""
    deadline = monotonic() + wait
    attempt = Attempt()
    body = {"provider": provider, "endpoint": endpoint, "maxCost": MAX_COST, "input": given}
    try:
        status, reply = await send("POST", "/v1/run", "run", body=body, query=SLICE, timeout=wait, attempt=attempt,
                                   headers={"Idempotency-Key": uuid4().hex})
    except ServiceError as error:
        if error.status_code == 502 and attempt.changed:
            raise Notice(SLOW) from None  # It left, and nobody knows how it ended.
        raise
    identifier = reply.get("runId") if isinstance(reply, dict) else None
    if not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", identifier):
        raise refused(status, reply) if status >= 400 else Unrecognized()
    path = "/v1/runs/" + identifier
    while reply.get("status") in ACTIVE:
        if monotonic() + POLL >= deadline:
            if reply.get("stoppable") is not False:
                await stop(send, path)
            raise Notice(SLOW)
        await asyncio.sleep(POLL)
        try:
            status, answer = await send("GET", path, "poll", query=SLICE, timeout=max(1.0, deadline - monotonic()))
        except ServiceError as error:
            if error.status_code != 502:
                raise
            continue  # The run goes on whether or not this question about it arrived.
        if status in (401, 403):
            raise refused(status, answer)
        if status < 400 and isinstance(answer, dict) and answer.get("status"):
            reply = answer
    return result(reply)


async def stop(send, path: str) -> None:
    """Asks Monid to stop a run nobody waits for any more. It is a courtesy: the answer changes nothing."""
    try:
        await send("POST", path + "/stop", "cancel", timeout=5.0)
    except ServiceError as error:
        if error.status_code != 502:
            raise


def result(reply: dict):
    """The data of a finished run, or why there is none."""
    if reply.get("status") == "BLOCKED":
        controls = reply.get("controls") if isinstance(reply.get("controls"), list) else []
        if any(isinstance(item, dict) and item.get("controlType") == "WORKSPACE_WALLET_BALANCE" for item in controls):
            raise Notice(CREDIT)
        raise Notice("A spending limit in Monid blocked this run. Tell the user an administrator can change it in Monid.")
    answered = reply.get("providerResponse")
    code = answered.get("httpStatus") if isinstance(answered, dict) else None
    if reply.get("status") != "COMPLETED":
        raise Notice(FAILED)
    if isinstance(code, int) and not 200 <= code < 300:
        if code in (400, 404, 422):
            raise Notice(f"The data source refused this input (HTTP {code}). Check the values, try another tool that fits, "
                         "or say what you could not find.")
        raise Notice(FAILED)
    output = reply.get("output")
    if isinstance(output, dict) and {"truncated", "sizeBytes", "text"} <= output.keys() and "outputSizeBytes" in reply:
        output = output["text"]  # A large output arrives as the start of its JSON text.
    return output


def dense(value, text: int | None = None, rows: int | None = None):
    """The data without its empty fields. With `text`, long texts and lists are cut, and long links and identifiers, which
    say nothing to a reader, are left out."""
    if isinstance(value, dict):
        items = {key: dense(item, text, rows) for key, item in value.items()}
        return {key: item for key, item in items.items() if item not in (None, "", [], {})}
    if isinstance(value, list):
        items = [item for item in (dense(item, text, rows) for item in value[:rows]) if item not in (None, "", [], {})]
        return items
    if text and isinstance(value, str):
        if len(value) > 80 and value.isascii() and not re.search(r"\s", value):
            return None
        return cut(value, text) if len(value) > text else value
    return value


def evidence(output, limit: int) -> str:
    """The data as text for the model. Everything is kept when it fits, then each text and list is shortened."""
    for text, rows in ((None, None), (2000, 20), (500, 10), (300, 5), (200, 5), (100, 5), (100, 3)):
        value = dense(output, text, rows)
        if value in (None, "", [], {}):
            return ""
        shown = value if isinstance(value, str) else dumps(value)
        if len(shown.encode()) <= limit:
            break
        if isinstance(output, str):
            break
    return shown
