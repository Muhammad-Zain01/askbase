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
from app.tools import registry, remote, remote_scope
from app.tools.knowledge import DESCRIPTION as KNOWLEDGE_DESCRIPTION
from app.tools.web import TOOLS as WEB_TOOLS
from app.tools.policy import KNOWLEDGE_ONLY, RemoteChoice, ToolPolicy
from app.tools.runtime import MAX_CALLS, Turn
from app.tools.scrapers import ContextDev, Firecrawl

# Each provider implements the same server-authorized web capabilities.
WEB_MAXIMA = {k: v["maximum"] for k, v in WebLimits.model_json_schema()["properties"].items()}
SCRAPERS = {"firecrawl": Firecrawl(), "contextdev": ContextDev()}

BUILTIN_DESCRIPTIONS = {
    "knowledge": KNOWLEDGE_DESCRIPTION,
    **{"web." + key: description for key, (_, _, description) in WEB_TOOLS.items()},
}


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
            instructions=settings["instructions"],
            remote=tuple(RemoteChoice(item.id, item.kind, name, revision=item.revision,
                                      instructions=item.instructions.get(name, ""))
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
        catalog["descriptions"] = BUILTIN_DESCRIPTIONS
        return dict(**catalog, knowledge_enabled=switches.get("knowledge", True), web_enabled=switches.get("web", True),
                    python_tools=[dict(**op, enabled=switches.get(op["name"], False))
                                  for op in self.python_tools(org_id, user_id)],
                    connectors=[self.connector_view(item) for item in self.connectors.catalog(org_id)])

    def instruct(self, org_id, user_id, change):
        if change.name not in BUILTIN_DESCRIPTIONS:
            if not change.name.startswith("python.") or not any(
                change.name == "python." + op["name"] for op in self.python_tools(org_id, user_id)
            ):
                raise ServiceError(404, "Tool not found.")
        self.repository.instruct(org_id, change.name, change.text)

    def instruct_remote(self, org_id, identifier, change):
        item = self.connectors.get(org_id, identifier)
        token = self.providers.decrypt(item.encrypted_token) if item.encrypted_token else None
        headers = json.loads(self.providers.decrypt(item.encrypted_headers)) if item.encrypted_headers else {}
        remote.protect_secrets(change.text, [token, *remote.credentials(headers)])
        self.connectors.instruct(org_id, item, change)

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

    def secrets(self, item):
        token = self.providers.decrypt(item.encrypted_token) if item.encrypted_token else None
        headers = json.loads(self.providers.decrypt(item.encrypted_headers)) if item.encrypted_headers else {}
        return token, headers

    def encrypt_pair(self, token, headers):
        return (self.providers.encrypt(token) if token else None,
                self.providers.encrypt(json.dumps(headers)) if headers else None)

    def review(self, item):
        return self.reviews.find(item.org_id, item.kind, item.url, remote_scope.secret_id(*self.secrets(item)),
                                 remote_scope.catalog_id(item.inventory))

    def connector_view(self, item):
        return remote.view(item, self.review(item))

    @staticmethod
    def submitted(body):
        token = body.token.get_secret_value() if getattr(body, "token", None) else None
        headers = {name: secret.get_secret_value() for name, secret in body.headers.items()}
        return token, headers

    def discovery(self, org, user, url, token, headers, previous=None):
        def check():
            self.admin_check(org, user)
            if previous and self.connectors.get(org, previous.id).revision != previous.revision:
                raise ServiceError(409, "The connection changed. Refresh again.")

        check()
        self.limiter.hit("connectors", org)
        with self.usage.scope(org, "probe"):
            result = asyncio.run(remote.list_tools(url, token, check, headers))
        check()
        return result

    def probe_mcp(self, org, user, body):
        token, headers = self.submitted(body)
        remote.protect_secrets([body.url, body.name], [token, *remote.credentials(headers)])
        inventory = self.discovery(org, user, body.url, token, headers)
        fingerprint = remote_scope.catalog_id(inventory)
        credential = remote_scope.secret_id(token, headers)
        review = self.reviews.find(org, "mcp", body.url, credential, fingerprint)
        proof = self.providers.encrypt(json.dumps([body.url, body.name, credential, fingerprint]))
        return {"preview": self.connectors.preview(org, user, proof), "sources": list(remote.sources(inventory, review)),
                "inventory_id": fingerprint}

    def _connect_remote(self, org_id, user_id, body):
        self.admin_check(org_id, user_id)
        token, headers = self.submitted(body)
        remote.protect_secrets(body.model_dump(exclude={"token", "headers"}), [token, *remote.credentials(headers)])
        definitions = {}
        generation = uuid4().hex
        if body.kind == "mcp":
            # Older one-step clients still take a one-use preview and verify a fresh inventory.
            ticket = body.preview or self.probe_mcp(org_id, user_id, body)["preview"]
            saved = self.connectors.consume(org_id, user_id, ticket)
            expected = json.loads(self.providers.decrypt(saved))
            if expected[:3] != [body.url, body.name, remote_scope.secret_id(token, headers)]:
                raise ServiceError(409, "Connection settings changed. Test again.")
            inventory = self.discovery(org_id, user_id, body.url, token, headers)
            if expected[3] != remote_scope.catalog_id(inventory):
                raise ServiceError(409, "The catalog changed. Test again.")
        else:
            inventory = remote.api_definition(body)
            name, source = next(iter(inventory.items()))
            definitions[uuid4().hex] = dict(source, source=name, upstream=source, review=uuid4().hex,
                                            legacy=True, generation=generation)
        encrypted_token, encrypted_headers = self.encrypt_pair(token, headers)
        item = DraftConnector(id=uuid4().hex, revision=uuid4().hex, name=body.name, kind=body.kind, url=body.url,
                              encrypted_token=encrypted_token, encrypted_headers=encrypted_headers,
                              generation=generation, scope={"headers": sorted(headers, key=str.lower)}, inventory=inventory,
                              definitions=definitions, enabled=[])
        self.connectors.add(org_id, item)
        return ConnectionResult(connector=self.connector_view(item), preview=None)

    def refresh_remote(self, org_id, user_id, identifier):
        item = self.connectors.get(org_id, identifier)
        if item.kind != "mcp":
            raise ServiceError(422, "Only MCP servers have a tool catalog.")
        inventory = self.discovery(org_id, user_id, item.url, *self.secrets(item), previous=item)
        self.connectors.refresh(org_id, item, inventory)

    def replace_credentials(self, org_id, user_id, identifier, body):
        self.admin_check(org_id, user_id)
        item = self.connectors.get(org_id, identifier)
        token, headers = self.submitted(body)
        prior_headers = set(self.secrets(item)[1])
        if set(headers) != prior_headers or (not token and not headers) or token and (headers or item.kind == "api"):
            raise ServiceError(422, "Replace exactly the original credentials.")
        remote.protect_secrets([item.name, item.url, item.inventory, item.definitions, item.instructions],
                               [token, *remote.credentials(headers)])
        inventory = item.inventory
        if item.kind == "mcp":
            inventory = self.discovery(org_id, user_id, item.url, token, headers, previous=item)
        self.connectors.refresh(org_id, item, inventory, rotation=self.encrypt_pair(token, headers))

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
