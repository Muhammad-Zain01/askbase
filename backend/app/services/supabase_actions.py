"""Possession of the originating browser proof and a single-use review are both required."""
import asyncio
import json
from time import time

from app.core.errors import ServiceError
from app.core.security import new_secret
from app.repositories.supabase_repository import ActionRepository
from app.schemas.supabase import Result
from app.tools.supabase import GatewayConflict
from app.tools.supabase_mapping import checked_rows, payload
from app.tools.supabase_runtime import actor, allowed


class SupabaseActions:
    def __init__(self, tools):
        self.tools = tools
        self.records = ActionRepository(tools.connectors.engine)
        self.keys = tools.providers

    def activate(self, org, events, message):
        if not events or not getattr(events, "proposal", None):
            return
        events.check()
        context, args = events.proposal
        self.authorize(org, context)
        encrypted = self.keys.encrypt(json.dumps(args))
        events.review_id = self.records.activate(org, context, message, events.approval_proof, encrypted)
        events.proposal = None

    def authorize(self, org, ctx):
        name, version = ctx["name"], ctx["version"]
        role = actor(self.tools, org, ctx["user"], ctx["channel"], version)
        item = self.tools.supabase.item(org, ctx["connector"], ctx["revision"])
        definition = item.definitions.get(name)
        if (not self.tools.supabase.enabled or not definition or definition["effect"] != "write"
                or definition["review"] != ctx["review"] or item.gateway["generation"] != ctx["generation"]
                or item.gateway.get("epoch") != ctx["epoch"]
                or not allowed(item, name, definition, role, ctx["channel"])):
            raise ServiceError(403, "This change is no longer authorized.")
        if version:
            frozen = self.tools.retrieval.versions.tools(org, version)
            selected = any(op["connector_id"] == item.id and op["name"] == name and op["definition"] == definition
                           for op in frozen["operations"])
        else:
            selected = name in item.enabled
        if not selected:
            raise ServiceError(409, "This operation is no longer selected.")
        return item, definition

    def handle(self, org, identifier, proof, body, *, user=None, channel=None):
        self.tools.limiter.hit("supabase-" + body.action, org)
        record = self.records.load(org, identifier, proof, user, channel)
        context = record.context
        expired = record.expires <= time()
        if record.status == "pending" and expired:
            self.records.expire(org)
            return {"status": "expired"}
        if record.status == "pending" and body.action == "cancel":
            self.records.pending(org, identifier, cancel=True)
            return {"status": "declined"}

        def check():
            self.records.load(org, identifier, proof, user, channel)
            return self.authorize(org, context)

        item, definition = check()
        if record.status == "completed":
            return {"status": "completed", "rows": json.loads(self.keys.decrypt(record.receipt))}
        if record.status in ("declined", "expired", "rejected"):
            return {"status": record.status}
        if record.status in ("sending", "unknown"):
            if body.action != "status":
                return {"status": "unknown"}
            data = dict(op="receipt", request_id=identifier, operation=context["name"],
                        audience="public" if channel else "workspace")
        else:
            args = json.loads(self.keys.decrypt(record.encrypted))
            if body.action in ("review", "revise"):
                replacement = None
                if body.action == "revise":
                    args = body.inputs
                    replacement = self.keys.encrypt(json.dumps(args))
                request = payload(definition, args, public=bool(channel), partial=body.action == "review")
                parameters = definition["parameters"]
                fields = [{"name": name, "type": prop["type"], "required": name in parameters["required"]}
                          for name, prop in parameters["properties"].items()]
                missing = not request["values"] or not set(parameters["required"]) <= args.keys()
                capability = new_secret()
                self.records.pending(org, identifier, expected=record.encrypted, issue=capability,
                                     confirm=body.approval, replacement=replacement)
                return dict(status="pending", label=definition["spec"]["label"], action=request["target"]["action"],
                            values=request["values"], filters=request["filters"], approval=capability,
                            fields=fields, inputs=args, missing=missing)
            request = payload(definition, args, public=bool(channel))
            if body.action != "confirm":
                raise ServiceError(409, "Review the change before confirming.")
            self.records.pending(org, identifier, expected=record.encrypted, confirm=body.approval)
            data = dict(request, op="execute", operation=context["name"], request_id=identifier)
        try:
            check()
        except ServiceError:
            if data["op"] == "execute":
                self.records.finish(org, identifier, "rejected")
            raise
        try:
            surface = "version" if context["version"] else "draft"
            if channel:
                surface = "widget" if self.tools.channels.get(org, channel)["kind"] == "widget" else "hosted"
            with self.tools.usage.scope(org, surface, version=context["version"]):
                result = asyncio.run(self.tools.supabase.call(item, check, data, Result))
            receipt = checked_rows(definition, result)["rows"]
            check()
            self.records.finish(org, identifier, "completed", self.keys.encrypt(json.dumps(receipt)))
            return {"status": "completed", "rows": receipt}
        except GatewayConflict:
            self.records.finish(org, identifier, "rejected")
            return {"status": "rejected"}
        except Exception:
            # A missing receipt, crash or malformed reply cannot prove the absence of a change.
            self.records.finish(org, identifier, "unknown")
            return {"status": "unknown"}
