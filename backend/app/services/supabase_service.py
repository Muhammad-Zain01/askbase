"""Tenant-bound connector management. No local transaction spans a gateway request."""
import asyncio
import logging
from contextlib import nullcontext
from threading import Lock
from time import monotonic, time
from uuid import uuid4

from pydantic import TypeAdapter

from app.core.errors import ServiceError
from app.models.tools import DraftConnector
from app.schemas.connectors import ConnectionResult
from app.schemas.supabase import Page, Result, Spec, Unchanged, Validated
from app.tools import remote, supabase
from app.tools.supabase_mapping import checked_rows, compatible, compile_spec, payload


discovery = TypeAdapter(Page | Unchanged)
audit = logging.getLogger("askbase.supabase.audit")


class SupabaseService:
    def __init__(self, tools, enabled):
        self.tools = tools
        self.records = tools.connectors
        self.enabled = enabled
        self.locks = [Lock() for _ in range(64)]

    def admin(self, org, user):
        if not self.enabled:
            raise ServiceError(403, "Supabase tools are disabled on this installation.")
        self.tools.admin_check(org, user)

    def inspect(self, org, user, url, binding, token):
        self.admin(org, user)
        self.tools.limiter.hit("supabase-probe", org)

        def check():
            self.admin(org, user)

        with self.tools.usage.scope(org, "probe"):
            result = asyncio.run(supabase.request(org, url, binding, token, check, {"op": "inspect"}, supabase.Inspection))
        check()
        return result.count

    def probe(self, org, user, body):
        token = body.token.get_secret_value()
        remote.protect_secrets(body.name, [token])
        return {"count": self.inspect(org, user, body.url, body.binding, token)}

    def connect(self, org, user, body):
        summary = self.probe(org, user, body)
        item = DraftConnector(id=uuid4().hex, revision=uuid4().hex, name=body.name, kind="supabase", url=body.url,
                              encrypted_token=self.tools.providers.encrypt(body.token.get_secret_value()),
                              definitions={}, enabled=[], changed=[],
                              gateway=dict(summary, binding=body.binding, generation=uuid4().hex, suspended=False))
        self.admin(org, user)
        self.records.add(org, item)
        return ConnectionResult(connector=remote.view(item), preview=None)

    def rotate(self, org, user, item, token):
        count = self.inspect(org, user, item.url, item.gateway["binding"], token)
        remote.protect_secrets(item.definitions, [token])
        encrypted = self.tools.providers.encrypt(token)
        self.admin(org, user)
        self.records.rotate_gateway(org, item, encrypted, count)

    def item(self, org, identifier, revision=None):
        item = self.records.get(org, identifier)
        if item.kind != "supabase":
            raise ServiceError(404, "Connection not found.")
        if revision and item.revision != revision:
            raise ServiceError(409, "Reload this connection and review its changes.")
        return item

    async def call(self, item, check, data, model, *, probe=False):
        if not self.enabled or item.gateway["suspended"]:
            raise ServiceError(403, "Supabase tools are suspended.")
        token = self.tools.providers.decrypt(item.encrypted_token)
        started = monotonic()
        outcome = "unknown" if data.get("request_id") else "failed"
        try:
            with self.tools.usage.scope(item.org_id, "probe") if probe else nullcontext():
                reply = await supabase.request(item.org_id, item.url, item.gateway["binding"], token, check, data, model)
            outcome = "received"
            return reply
        except supabase.GatewayConflict:
            outcome = "conflict"
            raise
        finally:
            # Only server-generated references. Never include the request, result, URL, label or exception.
            name = data.get("operation")
            if name and name in item.definitions:
                audit.info("org=%s operation=%s revision=%s audience=%s attempt=%s time=%d duration_ms=%d outcome=%s",
                           item.org_id, name, item.definitions[name]["review"], data.get("audience"),
                           data.get("request_id") or uuid4().hex, time(), 1000 * (monotonic() - started), outcome)

    def discover(self, org, user, identifier, *, offset=0, revision="", search="", force=False):
        self.admin(org, user)
        self.tools.limiter.hit("supabase-discovery", org)
        started = time()
        with self.locks[hash((org, identifier)) % len(self.locks)]:
            self.admin(org, user)
            item = self.item(org, identifier)

            def check():
                self.admin(org, user)
                self.item(org, identifier, item.revision)

            first = not offset and not search
            cached = self.records.cached(org, identifier) if first else None
            if cached and not item.gateway.get("offline") and cached["checked"] >= started - (0 if force else 300):
                return cached
            data = dict(op="discover", offset=offset, revision=revision, search=search)
            if cached:
                data["if_revision"] = cached["revision"]
            try:
                result = asyncio.run(self.call(item, check, data, discovery, probe=True))
                if isinstance(result, Unchanged):
                    if not cached or result.revision != cached["revision"]:
                        raise ServiceError(502, "The gateway returned a different catalog.")
                    result = Page.model_validate({k: cached[k] for k in Page.model_fields})
                objects = {(obj.id, obj.action): obj for obj in result.objects}
                if (len(objects) != len(result.objects) or offset + len(objects) > result.total
                        or (result.total > offset and not objects) or (offset and result.revision != revision)):
                    raise ServiceError(502, "The gateway returned an incomplete page.")
            except ServiceError:
                check()
                if first:
                    self.records.store_page(org, item, None, set(), failed=True)
                    if cached:
                        return dict(cached, offline=True)
                raise
            self.admin(org, user)
            stale = set()
            for name, definition in item.definitions.items():
                target = Spec.model_validate(definition["spec"]).target
                live = objects.get((target.id, target.action))
                if (live or (first and len(objects) == result.total)) and not compatible(target, live):
                    stale.add(name)
            previous = {(o["id"], o["action"]) for o in (cached or {}).get("objects", [])}
            page = dict(result.model_dump(), checked=time(), offline=False,
                        new=[o.id for key, o in objects.items() if first and cached and key not in previous])
            stale.difference_update(item.gateway.get("stale", []))
            if first or stale:
                self.records.store_page(org, item, page if first else None, stale)
            self.item(org, identifier, None if stale else item.revision)
            return page

    def verify(self, item, spec, check):
        target = spec.target
        live = asyncio.run(self.call(item, check, dict(op="describe", id=target.id, action=target.action), type(target), probe=True))
        if not compatible(target, live):
            raise ServiceError(409, "The schema changed. Refresh and review the selected fields.")
        check()

    def approve(self, org, user, item, change):
        if change.name not in item.definitions:
            raise ServiceError(404, "Tool not found.")
        self.tools.limiter.hit("supabase-review", org)

        def check():
            self.admin(org, user)
            self.item(org, item.id, change.revision)

        check()
        self.verify(item, Spec.model_validate(item.definitions[change.name]["spec"]), check)

    def configure(self, org, user, identifier, body, name=None, *, preview=False):
        self.admin(org, user)
        self.tools.limiter.hit("supabase-preview" if preview else "supabase-save", org)
        item = self.item(org, identifier, body.revision)
        definition = compile_spec(body.spec, item.gateway["binding"])
        remote.protect_secrets(definition, [self.tools.providers.decrypt(item.encrypted_token)])

        def check():
            self.admin(org, user)
            self.item(org, identifier, body.revision)

        if not preview:
            self.verify(item, body.spec, check)
            return self.records.operation(org, item, name, definition)
        data = payload(definition, body.sample, public=bool(body.spec.channels))
        if definition["effect"] == "write":
            asyncio.run(self.call(item, check, dict(data, op="validate"), Validated, probe=True))
            check()
            return {"preview": True, "values": data["values"], "filters": data["filters"]}
        result = asyncio.run(self.call(item, check, dict(data, op="execute"), Result, probe=True))
        check()
        return checked_rows(definition, result)
