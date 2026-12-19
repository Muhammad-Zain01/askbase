import asyncio
import json
from uuid import uuid4

from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.roles import at_least
from app.models.tools import WEB_FIELDS, DraftConnector
from app.repositories.channel_repository import ChannelRepository
from app.repositories.connector_repository import ConnectorRepository
from app.repositories.tool_repository import ToolRepository
from app.core.target import Target
from app.schemas.connectors import ConnectionResult
from app.schemas.web import WebLimits
from app.services.member_service import MemberService
from app.services.retrieval_service import RetrievalService
from app.services.usage_service import UsageRecorder
from app.tools import registry, remote
from app.tools.policy import KNOWLEDGE_ONLY, RemoteChoice, ToolPolicy
from app.tools.runtime import MAX_CALLS, Turn
from app.tools.scrapers import ContextDev, Firecrawl

# Each provider implements the same server-authorized web capabilities.
WEB_MAXIMA = {k: v["maximum"] for k, v in WebLimits.model_json_schema()["properties"].items()}
SCRAPERS = {"firecrawl": Firecrawl(), "contextdev": ContextDev()}


class ToolService:
    def __init__(self, providers, repository: ToolRepository, members: MemberService, limiter: RateLimiter,
                 connectors: ConnectorRepository, retrieval: RetrievalService, usage: UsageRecorder,
                 channels: ChannelRepository):
        self.usage = usage
        self.channels = channels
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

    def check_caller(self, turn):
        """Who is asking, checked again before every tool call. A signed-in member must still belong to the
        organization. A visitor turn is identified by its channel, which must still exist, belong to the organization
        and be on. An evaluation reads the knowledge only. A turn with none of these is refused."""
        if turn.user_id:
            self.check_member(turn)
        elif turn.channel_id:
            if not self.channels.serving(turn.org_id, turn.channel_id):
                raise ServiceError(409, "This assistant is not available.")
        elif not turn.evaluation:
            raise ServiceError(404, "Organization not found.")

    def policy_for(self, turn) -> ToolPolicy:
        """The one decision about what a turn may use. The workspace Draft follows the Tools page switches, a version
        uses its frozen tools, and an evaluation reads the knowledge only, whatever its target's tools are."""
        if turn.evaluation:
            return KNOWLEDGE_ONLY
        if turn.workspace_draft:
            return self.draft_policy(turn.org_id)
        if turn.target.kind == "version":
            return ToolPolicy.frozen(self.retrieval.versions.tools(turn.org_id, turn.target.version))
        return KNOWLEDGE_ONLY

    def draft_policy(self, org_id) -> ToolPolicy:
        settings = self.repository.policy(org_id)
        switches = settings["draft_switches"]
        return ToolPolicy(
            knowledge=switches.get("knowledge", True),
            web=frozenset(WEB_FIELDS) if switches.get("web", True) else frozenset(),
            web_call_limit=settings["web_call_limit"],
            remote=tuple(RemoteChoice(item.id, item.kind, name, revision=item.revision)
                         for item in self.connectors.catalog(org_id) for name in item.enabled),
            python=frozenset(name for name, on in switches.items() if on and name not in ("knowledge", "web")),
            live=True,
        )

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
        pipeline = self.retrieval.versions.pipeline(org_id, target)
        turn = Turn(org_id, target, pipeline, None, None, self.retrieval, user_id=user_id)
        return [
            {"name": op.operation_id, "label": op.label or op.name, "description": op.description}
            for factory in registry.python_groups()
            for op in factory(turn, self, "").operations
        ]

    def catalog(self, org_id, user_id):
        catalog = self.web_catalog(org_id)
        switches = catalog.pop("draft_switches")
        return dict(**catalog, supabase_available=self.supabase.enabled, knowledge_enabled=switches.get("knowledge", True), web_enabled=switches.get("web", True),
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

        if body.kind == "supabase":
            return self.supabase.connect(org_id, user_id, body)
        self.limiter.hit("connectors", org_id)
        token, headers = None, {}
        if body.kind == "api":
            headers = {name: secret.get_secret_value() for name, secret in body.headers.items()}
        elif body.token:
            token = body.token.get_secret_value()
        remote.protect_secrets(body.model_dump(exclude={"token", "headers"}), [token, *remote.credentials(headers)])
        preview = None
        if body.kind == "api":
            definitions = remote.api_definition(body)
            if body.method == "GET":
                # A write is never sent while connecting.
                (operation,) = definitions.values()
                preview = asyncio.run(remote.api_call(operation, headers, body.sample, check))
        else:
            definitions = asyncio.run(remote.list_tools(body.url, token, check))
            if not definitions:
                raise ServiceError(422, "No compatible read-only tools found. Check the server and its tool annotations.")
        check()
        item = DraftConnector(id=uuid4().hex, revision=uuid4().hex, name=body.name, kind=body.kind, url=body.url,
                              encrypted_token=self.providers.encrypt(token) if token else None,
                              encrypted_headers=self.providers.encrypt(json.dumps(headers)) if headers else None,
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
        if item.kind == "supabase":
            self.supabase.discover(org_id, user_id, identifier, force=True)
            return
        if item.kind != "mcp":
            raise ServiceError(422, "Only MCP servers have a tool catalog.")
        self.limiter.hit("connectors", org_id)
        token = self.providers.decrypt(item.encrypted_token) if item.encrypted_token else None
        definitions = asyncio.run(remote.list_tools(item.url, token, check))
        check()
        self.connectors.refresh(org_id, item, definitions)

    def replace_credentials(self, org_id, user_id, identifier, body):
        """Keep frozen tools on rotation. Only the Supabase gateway requires a fresh binding probe."""
        self.admin_check(org_id, user_id)
        item = self.connectors.get(org_id, identifier)
        token = body.token.get_secret_value() if body.token else None
        headers = {name: secret.get_secret_value() for name, secret in body.headers.items()}
        if item.kind == "supabase":
            if headers:
                raise ServiceError(422, "Supply only the integration secret.")
            return self.supabase.rotate(org_id, user_id, item, token)
        if item.kind == "mcp":
            if not token or headers:
                raise ServiceError(422, "Enter the new bearer token.")
        else:
            (operation,) = item.definitions.values()
            if token or not headers or set(headers) != set(operation["request"]["headers"]):
                raise ServiceError(422, "Enter a new value for each secret header of this connection.")
        remote.protect_secrets([item.name, item.url, item.definitions], [token, *remote.credentials(headers)])
        self.connectors.replace_credentials(
            org_id, identifier,
            self.providers.encrypt(token) if token else None,
            self.providers.encrypt(json.dumps(headers)) if headers else None,
        )

    def switch_remote(self, org_id, identifier, change, *, user=None):
        item = self.connectors.get(org_id, identifier)
        if item.kind == "supabase" and change.enabled:
            self.supabase.approve(org_id, user, item, change)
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
