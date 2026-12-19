"""Bind only reviewed browser operations. Policy and generation are rechecked at each send."""
import hashlib
import json

from langchain_core.tools import ToolException

from app.core.errors import ServiceError
from app.core.roles import at_least
from app.repositories.base import utc_now
from app.schemas.rag import Citation
from app.schemas.supabase import Result, browser_grants
from app.tools.remote import input_model, model_name, stated
from app.tools.runtime import Operation
from app.tools.supabase_mapping import checked_rows, payload


def allowed(item, name, definition, role, channel):
    gateway = item.gateway
    if (not gateway or not item.encrypted_token or gateway["suspended"] or name in item.changed
            or name in gateway.get("held", []) or name in gateway.get("stale", [])
            or item.definitions.get(name) != definition or definition["binding"] != gateway["binding"]):
        return False
    spec = definition["spec"]
    if role:
        return at_least(role, "admin") or (spec["members"] and spec["target"]["action"] != "update")
    return bool(channel and channel in browser_grants(gateway, definition) and spec["target"]["public"] and spec["public_review"]
                and spec["target"]["action"] in {"select", "insert", "rpc"})


def actor(service, org, user, channel, version):
    if user and not channel:
        return service.members.role_in(org, user)
    if channel and not user and version:
        channels = service.retrieval.versions.channels
        row = service.channels.get(org, channel)
        if row["kind"] in ("web", "widget") and row["enabled"] and channels.resolve_version(org, channel) == version:
            return None
    raise ServiceError(403, "This chat no longer has access.")


def bind(turn, service, connectors, policy, question):
    if (not service.supabase.enabled or turn.evaluation or not getattr(turn.events, "browser", False)
            or turn.channel not in (None, "hosted", "widget")):
        return
    role = actor(service, turn.org_id, turn.user_id, turn.channel_id, turn.version)
    for choice in policy.remote:
        item = connectors.get(choice.connector_id)
        if choice.kind != "supabase" or not item or item.kind != choice.kind:
            continue
        definition = choice.definition or item.definitions.get(choice.name)
        if (definition and allowed(item, choice.name, definition, role, turn.channel_id)
                and (definition["effect"] == "read" or getattr(turn.events, "approval_proof", None))):
            yield operation(turn, service, item, choice, definition, question)


def operation(turn, service, item, choice, definition, question):
    spec = definition["spec"]
    public = bool(turn.channel_id)
    write = definition["effect"] == "write"

    def check():
        turn.events.check()
        current = service.connectors.check(turn.org_id, item.id, choice.name, revision=choice.revision,
                                           definition=choice.definition)
        role = actor(service, turn.org_id, turn.user_id, turn.channel_id, turn.version)
        if (not service.supabase.enabled or current.gateway.get("epoch") != item.gateway.get("epoch")
                or current.gateway["generation"] != item.gateway["generation"]
                or not allowed(current, choice.name, definition, role, turn.channel_id)):
            raise ServiceError(403, "This operation is no longer authorized.")
        return current

    def parameters(args):
        return payload(definition, args.model_dump(exclude_none=True), public=public, partial=write)

    def identity(args):
        if any(value is None for value in args.model_dump(exclude_unset=True).values()):
            raise ToolException("Omit values that were not supplied.")
        for value in args.model_dump(exclude_none=True).values():
            if not isinstance(value, bool) and not stated(value, question):
                raise ToolException("Ask for the exact value in this message.")
        parameters(args)
        return args.model_dump_json()

    async def execute(args):
        current = check()
        service.limiter.hit("supabase-execute", turn.org_id)
        data = dict(parameters(args), operation=choice.name, op="execute")
        if definition["effect"] != "read":
            service.limiter.hit("supabase-proposal", turn.org_id)
            turn.events.proposal = (dict(connector=item.id, name=choice.name, review=definition["review"],
                                         generation=item.gateway["generation"], epoch=item.gateway.get("epoch"),
                                         user=turn.user_id, channel=turn.channel_id,
                                         version=turn.version, revision=choice.revision),
                                    args.model_dump(exclude_none=True))
            return []
        result = await service.supabase.call(current, check, data, Result)
        check()
        rows = checked_rows(definition, result)
        # Encode complete rows only, with an explicit indication if the evidence budget limited the result.
        label = spec["label"]
        selected = []
        for row in rows["rows"]:
            candidate = json.dumps({"rows": [*selected, row], "more": False}, ensure_ascii=False)
            if len(json.dumps({"id": 99, "source": label, "text": candidate}, ensure_ascii=False).encode()) + 2 > turn.evidence_limit:
                rows["more"] = True
                break
            selected.append(row)
        if rows["rows"] and not selected:
            raise ServiceError(422, "Narrow the search or select fewer fields.")
        text = json.dumps({"rows": selected, "more": rows["more"]}, ensure_ascii=False)
        return [Citation(id=1, kind="tool", filename=label, page=None, chunk=1,
                         point_id=hashlib.sha256(args.model_dump_json().encode()).hexdigest(),
                         text=text, chunk_size=len(text), chunk_overlap=0, score=None, fetched_at=utc_now())]

    return Operation(operation_id=choice.operation_id, name=model_name(item, choice.name), label=spec["label"],
                     schema=input_model(dict(definition["parameters"], required=[]) if write else definition["parameters"],
                                        nullable_defaults=True),
                     provider=item.name, connection_id=item.id,
                     proposal=definition["effect"] == "write",
                     description=("Prepare for confirmation only. " if definition["effect"] == "write" else "")
                                 + definition["description"], check_access=check, execute=execute, identity=identity,
                     budgets=("remote",), kind="tool", complete_rows=True)
