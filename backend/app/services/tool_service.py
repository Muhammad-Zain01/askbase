import asyncio
from uuid import uuid4

from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.roles import at_least
from app.models.tools import WEB_FIELDS, DraftConnector
from app.repositories.connector_repository import ConnectorRepository
from app.repositories.tool_repository import ToolRepository
from app.repositories.vector_repository import Target
from app.schemas.connectors import ConnectionResult
from app.schemas.web import WebLimits
from app.services.member_service import MemberService
from app.services.retrieval_service import RetrievalService
from app.services.usage_service import UsageRecorder
from app.tools import registry, remote
from app.tools.runtime import MAX_CALLS, Turn
from app.tools.scrapers import ContextDev, Firecrawl

# Each provider implements the same server-authorized web capabilities.
WEB_MAXIMA = {k: v["maximum"] for k, v in WebLimits.model_json_schema()["properties"].items()}
SCRAPERS = {"firecrawl": Firecrawl(), "contextdev": ContextDev()}


class ToolService:
    def __init__(self, providers, repository: ToolRepository, members: MemberService, limiter: RateLimiter,
                 connectors: ConnectorRepository, retrieval: RetrievalService, usage: UsageRecorder):
        self.usage = usage
        self.connectors = connectors
        self.retrieval = retrieval
        self.limiter = limiter
        self.providers = providers
        self.repository = repository
        self.members = members

    def check_member(self, turn):
        if not turn.user_id:
            raise ServiceError(404, "Organization not found.")
        self.members.role_in(turn.org_id, turn.user_id)

    def activity_visible(self, org_id, *, public=False):
        return self.repository.policy(org_id)["visitor_activity" if public else "workspace_activity"]

    @staticmethod
    def provider(name):
        if name not in SCRAPERS:
            raise ServiceError(404, "Integration not found.")
        return SCRAPERS[name]

    def extractor(self, org_id):
        key = self.repository.policy(org_id)["scraper"]
        return {"id": key, "name": self.provider(key).name} if key else None

    def python_tools(self, org_id, user_id):
        target = Target.draft()
        pipeline = self.retrieval.releases.pipeline(org_id, target)
        turn = Turn(org_id, target, pipeline, None, None, self.retrieval, user_id=user_id)
        return [
            {"name": op.operation_id, "label": op.label or op.name, "description": op.description}
            for factory in registry.python_groups()
            for op in factory(turn, self, "").operations
        ]

    def catalog(self, org_id, user_id):
        catalog = self.web_catalog(org_id)
        switches = catalog.pop("draft_switches")
        return dict(**catalog, knowledge_enabled=switches.get("knowledge", True), web_enabled=switches.get("web", True),
                    python_tools=[dict(**op, enabled=switches.get(op["name"], False))
                                  for op in self.python_tools(org_id, user_id)],
                    connectors=[remote.view(item) for item in self.connectors.catalog(org_id)])

    def switch(self, org_id, user_id, change):
        if change.name not in ("knowledge", "web") and not any(
            op["name"] == change.name for op in self.python_tools(org_id, user_id)
        ):
            raise ServiceError(404, "Tool not found.")
        self.repository.switch(org_id, change.name, change.enabled)

    def admin_check(self, org_id, user_id):
        if not at_least(self.members.role_in(org_id, user_id), "admin"):
            raise ServiceError(403, "Only administrators can manage connections.")

    def connect_remote(self, org_id, user_id, body):
        with self.usage.scope(org_id, "probe"):
            return self._connect_remote(org_id, user_id, body)

    def _connect_remote(self, org_id, user_id, body):
        def check():
            self.admin_check(org_id, user_id)

        self.limiter.hit("connectors", org_id)
        token = body.token.get_secret_value() if body.token else None
        remote.protect_token(body.model_dump(exclude={"token"}), token)
        preview = None
        if body.kind == "api":
            definitions = remote.api_definition(body)
            preview = asyncio.run(remote.api_call(body.url, token, body.fields, body.sample, check))
        else:
            definitions = asyncio.run(remote.list_tools(body.url, token, check))
            if not definitions:
                raise ServiceError(422, "No compatible read-only tools found. Check the server and its tool annotations.")
        check()
        item = DraftConnector(id=uuid4().hex, revision=uuid4().hex, name=body.name, kind=body.kind, url=body.url,
                              encrypted_token=self.providers.encrypt(token) if token else None,
                              definitions=definitions, enabled=[])
        self.connectors.add(org_id, item)
        return ConnectionResult(connector=remote.view(item), preview=preview)

    def refresh_remote(self, org_id, user_id, identifier):
        with self.usage.scope(org_id, "probe"):
            return self._refresh_remote(org_id, user_id, identifier)

    def _refresh_remote(self, org_id, user_id, identifier):
        def check():
            self.admin_check(org_id, user_id)

        item = self.connectors.get(org_id, identifier)
        if item.kind != "mcp":
            raise ServiceError(422, "Only MCP servers have a tool catalog.")
        self.limiter.hit("connectors", org_id)
        token = self.providers.decrypt(item.encrypted_token) if item.encrypted_token else None
        definitions = asyncio.run(remote.list_tools(item.url, token, check))
        check()
        self.connectors.refresh(org_id, item, definitions)

    def switch_remote(self, org_id, identifier, change):
        self.connectors.toggle(org_id, identifier, change)

    def remove_remote(self, org_id, identifier):
        self.connectors.remove(org_id, identifier)

    def web_catalog(self, org_id):
        connections = self.repository.connections(org_id)
        settings = self.repository.policy(org_id)
        return dict(
            **settings,
            integrations=[
                {
                    "id": name,
                    "maxima": WEB_MAXIMA, "max_calls": MAX_CALLS,
                    "name": adapter.name,
                    "connected": name in connections,
                    "limits": connections.get(name, {}).get("limits", WebLimits().model_dump()),
                    "saved_capabilities": connections.get(name, {}).get("saved_capabilities", []),
                    "origins": connections.get(name, {}).get("origins", []),
                    "restrict_websites": connections.get(name, {}).get("restrict_websites", False),
                    "tested_at": connections.get(name, {}).get("tested_at"),
                    "verified": connections.get(name, {}).get("verified", False),
                }
                for name, adapter in SCRAPERS.items()
            ],
        )

    def update(self, org_id, changes):
        for field in WEB_FIELDS:
            if changes.get(field) is not None:
                self.provider(changes[field])
        self.repository.set_policy(org_id, changes)

    def configure(self, org_id, name, body=None):
        self.provider(name)
        encrypted = self.providers.encrypt(body.api_key.get_secret_value()) if body and body.api_key else None
        changes = body.model_dump(exclude={"api_key"}, exclude_unset=True) if body else None
        self.repository.configure(org_id, name, changes, encrypted)

    def scrape(self, org_id, name, url, events=None):
        return self.execute(org_id, name, "scraper", url, events=events)

    def execute(self, org_id, name, capability, value, *, freshness=None, events=None, stopped=None, check_caller=None):
        if capability not in WEB_FIELDS:
            raise ServiceError(422, "Unknown web tool.")
        adapter = self.provider(name)
        def snapshot():
            return self.repository.credentials(org_id, name, capability=capability, with_limits=True)

        encrypted, origins, limits = snapshot()
        self.limiter.hit("page", org_id)

        def check_access():
            # Stop or a changed connection during DNS, robots or page checks must prevent a paid call.
            if events:
                events.check()
            if stopped and stopped.is_set():
                raise ServiceError(409, "This web request was cancelled.")
            if check_caller:
                check_caller()
            if snapshot() != (encrypted, origins, limits):
                raise ServiceError(409, "This integration changed. Try again.")

        key = self.providers.decrypt(encrypted)
        if capability == "scraper":
            return adapter.scrape(key, value, origins, before_request=check_access)
        return adapter.run(key, capability, value, origins, check_access, freshness, limits=limits)

    def test(self, org_id, name, value, capability="scraper"):
        with self.usage.scope(org_id, "probe"):
            return self._test(org_id, name, value, capability)

    def _test(self, org_id, name, value, capability):
        adapter = self.provider(name)
        self.limiter.hit("page", org_id)

        def snapshot():
            return self.repository.credentials(org_id, name, testing=True, with_limits=True)

        encrypted, origins, limits = snapshot()

        def check():
            if snapshot() != (encrypted, origins, limits):
                raise ServiceError(409, "The integration changed. Test it again.")

        key = self.providers.decrypt(encrypted)
        if capability == "scraper":
            adapter.scrape(key, value, origins, before_request=check)
            self.repository.verify(org_id, name, (encrypted, origins))
            return
        if capability == "search_news" and name == "contextdev" and origins and len(origins) > 3:
            raise ServiceError(422, "Context.dev news supports up to three allowed websites.")
        rows = adapter.run(key, capability, value, origins, check, limits=limits)
        check()
        if not rows:
            raise ServiceError(422, "No usable results. Try a different input or check allowed websites.")
