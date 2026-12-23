"""Monid in workspace Draft chat: find a tool, read its fields, run it. One switch on the Tools page covers all three."""

import hashlib
import json
from pathlib import Path
from time import monotonic

from pydantic import BaseModel, ConfigDict, Field

from app.core.errors import TURN_SECONDS, ServiceError
from app.repositories.base import utc_now
from app.schemas.rag import Citation
from app.tools.apps import monid
from app.tools.apps.errors import Notice
from app.tools.outbound import ResponseBudget, outbound
from app.tools.private_text import copied
from app.tools.remote import available, credentials, credentials_available, keep_reply, protect_secrets
from app.tools.runtime import MAX_GUIDANCE_BYTES, Operation, ToolGroup

MAX_RUNS = 2
MAX_CALLS = 8  # Two tries of the three steps, one knowledge search and one spare.
WRITING = 10  # Seconds of the turn kept for writing the answer.
PROMPT = (Path(__file__).parent / "monid_prompt.md").read_text(encoding="utf-8").strip().replace("{runs}", str(MAX_RUNS))
# Written in front of every source this app supplies. `ConversationService` recognises public data by it.
SOURCE = monid.NAME + " · "


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Search(Strict):
    query: str = Field(description="A short noun phrase for the kind of data.")


class Tool(Strict):
    provider: str = Field(description="Exactly as monid_discover returned it.")
    endpoint: str = Field(description="Exactly as monid_discover returned it.")


class Run(Tool):
    input: str = Field(description='JSON text with the places and fields from monid_inspect, such as {"queryParams":{"name":"value"}}.')


def strings(value) -> list[str]:
    """Every name and value in an input as text. Some tools accept field names that Monid did not give."""
    if isinstance(value, dict):
        return [text for name, item in value.items() for text in (str(name), *strings(item))]
    if isinstance(value, list):
        return [text for item in value for text in strings(item)]
    return [] if value is None or isinstance(value, bool) else [str(value)]


def monid_group(turn, service, question, policy) -> ToolGroup:
    connectors = {item.id: item for item in service.connectors.catalog(turn.org_id)}
    choice = next((choice for choice in policy.remote if choice.kind == "monid" and choice.connector_id in connectors
                   and choice.name in connectors[choice.connector_id].definitions), None)
    if choice is None:
        return ToolGroup([])
    item = connectors[choice.connector_id]
    definition = item.definitions[choice.name]
    if not available(turn, item, choice.name, definition) or not credentials_available(item, definition):
        return ToolGroup([])

    found: set[tuple[str, str]] = set()
    inspected: dict[tuple[str, str], dict] = {}
    asked: set[str] = set()
    # What Monid said in this turn. It is public, so the model may send it back.
    told: list[str] = []
    runs = 0
    waited = 0.0
    begun = monotonic()

    def check():
        if turn.events:
            turn.events.check()
        service.check_caller(turn)
        live = service.connectors.check(turn.org_id, item.id, choice.name, revision=choice.revision)
        if not available(turn, live, choice.name, live.definitions[choice.name]):
            raise ServiceError(409, "This tool is not available here.")
        return live

    def sender():
        live = check()
        saved = json.loads(service.providers.decrypt(live.encrypted_headers))
        secrets = credentials(saved)

        def before_send():
            if check().encrypted_headers != live.encrypted_headers:
                raise ServiceError(409, "The connection credentials changed. Try again.")

        async def send(method, path, operation, *, body=None, query=None, headers=None, timeout=15.0, attempt=None):
            url = monid.URL + path
            async with outbound(url, None, before_send, headers={**saved, **(headers or {})}, attempt=attempt,
                                budget=ResponseBudget(), timeout=timeout, usage=("monid", operation)) as client, client:
                response = await client.request(method, url, params=query, json=body)
                keep_reply(response, secrets)
                try:
                    reply = response.json()
                except ValueError:
                    reply = None
            protect_secrets(reply, secrets)
            return response.status_code, reply

        return send

    def refuse_private(values, *, topic=False):
        # Both lists are read now: evidence and earlier replies grow during the turn.
        private = [passage.text for (operation, _), passage in turn.evidence.items()
                   if passage.kind != "web" and operation != choice.operation_id + ".run"]
        if words := copied(values, [*private, *turn.private_replies], [question, *turn.said, *told], topic=topic):
            raise Notice(f'Nothing was sent. "{words}" comes from private information and not from the user. Leave it '
                               "out, or ask the user to write it in a message. Reply with kind='conversation' and no citations.")

    def once(key):
        if key in asked:
            raise Notice("You already have this result. Use it, or try something else.")
        return key

    def search_key(args):
        return "discover " + " ".join(args.query.split()).casefold()

    def inspect_key(args):
        return json.dumps(["inspect", args.provider, args.endpoint])

    def run_key(args, given):
        return json.dumps(["run", args.provider, args.endpoint, given], sort_keys=True)

    def search_identity(args):
        query = " ".join(args.query.split())
        if not 2 <= len(query) <= 100:
            raise Notice("Search with a short noun phrase of at most 100 characters.")
        refuse_private([query], topic=True)
        return once(search_key(args))

    def inspect_identity(args):
        if (args.provider, args.endpoint) not in found:
            raise Notice("Use monid_discover first, then a provider and endpoint exactly as it returned them.")
        return once(inspect_key(args))

    def run_identity(args):
        fields = inspected.get((args.provider, args.endpoint))
        if fields is None:
            raise Notice("Nothing was run. Read this tool's fields with monid_inspect first.")
        if runs >= MAX_RUNS:
            raise Notice("No runs are left for this answer. Answer from what you have, or say what you could not find.")
        given = monid.parsed(args.input, fields)
        refuse_private(strings(given))
        return once(run_key(args, given))

    async def search(args):
        service.limiter.hit("monid", turn.org_id)
        text, tools = await monid.discover(sender(), " ".join(args.query.split()), MAX_GUIDANCE_BYTES)
        found.update(tools)
        told.append(text)
        asked.add(search_key(args))
        return text

    async def inspect(args):
        service.limiter.hit("monid", turn.org_id)
        text, fields = await monid.inspect(sender(), args.provider, args.endpoint, MAX_GUIDANCE_BYTES)
        inspected[args.provider, args.endpoint] = fields
        told.append(json.dumps(fields, ensure_ascii=False))
        asked.add(inspect_key(args))
        return text

    async def run(args):
        nonlocal runs, waited
        # Nothing is awaited between the check and the count, so parallel runs cannot pass the limit together.
        if runs >= MAX_RUNS:
            raise Notice("No runs are left for this answer. Answer from what you have, or say what you could not find.")
        wait = min(monid.RUN_WAIT, monid.WAIT - waited, TURN_SECONDS - WRITING - (monotonic() - begun))
        if wait < min(5.0, monid.RUN_WAIT, monid.WAIT):
            raise Notice("No time is left for another run. Answer from what you have, or say what you could not find.")
        runs += 1
        service.limiter.hit("monid", turn.org_id)
        given = monid.parsed(args.input, inspected[args.provider, args.endpoint])
        asked.add(run_key(args, given))
        started = monotonic()
        try:
            output = await monid.run(sender(), args.provider, args.endpoint, given, wait)
        finally:
            waited += monotonic() - started
        check()
        # A second run, when one is left, needs room too. The last quarter covers the marks JSON adds.
        room = turn.remaining * 5 // 8 if runs < MAX_RUNS else turn.remaining
        limit = min(room, turn.evidence_limit) * 3 // 4
        whole = monid.evidence(output, limit)
        text = whole.encode()[:limit].decode(errors="ignore")
        if not text:
            return []
        told.append(text)
        return [Citation(
            id=1, kind="tool", filename=SOURCE + args.provider, page=None, chunk=1,
            point_id=hashlib.sha256(args.model_dump_json().encode()).hexdigest(), text=text, chunk_size=len(text),
            chunk_overlap=0, score=None, fetched_at=utc_now(), truncated=text != whole,
        )]

    shared = dict(kind="tool", provider=item.name, connection_id=item.id, check_access=check, switch=choice.operation_id)
    prompt = PROMPT + (f"\nUsage guidance: {choice.instructions}" if choice.instructions else "")
    return ToolGroup(
        [
            Operation(operation_id=choice.operation_id + ".discover", name="monid_discover", label="Find a data tool",
                      description="Step 1. Lists outside data tools for one need.", schema=Search, identity=search_identity,
                      execute=search, guidance=True, **shared),
            Operation(operation_id=choice.operation_id + ".inspect", name="monid_inspect", label="Read its fields",
                      description="Step 2. Returns the input fields of one listed tool.", schema=Tool, identity=inspect_identity,
                      execute=inspect, guidance=True, **shared),
            Operation(operation_id=choice.operation_id + ".run", name="monid_run", label="Get the data",
                      description="Step 3. Runs one inspected tool and returns its data.", schema=Run, identity=run_identity,
                      execute=run, **shared),
        ],
        instructions=prompt, max_calls=MAX_CALLS, outside=True,
    )
