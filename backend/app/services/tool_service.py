import asyncio
import json
from threading import Event
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi.encoders import jsonable_encoder

from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.roles import at_least
from app.models.tools import WEB_FIELDS, DraftConnector
from app.repositories.channel_repository import ChannelRepository
from app.repositories.connector_repository import ConnectorRepository
from app.repositories.tool_repository import ToolRepository
from app.repositories.tool_write_repository import ToolWriteRepository
from app.core.target import Target
from app.schemas.connectors import ConnectionResult
from app.schemas.rag import PendingDelete
from app.schemas.web import WebLimits
from app.services.member_service import MemberService
from app.services.retrieval_service import RetrievalService
from app.services.usage_service import UsageRecorder
from app.tools import registry, remote
from app.tools.apps import APPS
from app.tools.apps.errors import Refused
from app.tools.remote_schema import input_model
from app.tools.knowledge import DESCRIPTION as KNOWLEDGE_DESCRIPTION
from app.tools.web import TOOLS as WEB_TOOLS
from app.tools.policy import KNOWLEDGE_ONLY, VOICE_CHANNELS, RemoteChoice, ToolPolicy
from app.tools.practice import TEST_LIMIT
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
                 channels: ChannelRepository, writes: ToolWriteRepository):
        self.usage = usage
        self.channels = channels
        self.writes = writes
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
        and be on. An evaluation has no caller: the worker runs it. A turn with none of these is refused."""
        if turn.user_id:
            self.check_member(turn)
        elif turn.channel_id:
            if not self.channels.serving(turn.org_id, turn.channel_id):
                raise ServiceError(409, "This assistant is not available.")
        elif not turn.evaluation:
            raise ServiceError(404, "Organization not found.")

    def policy_for(self, turn) -> ToolPolicy:
        """The one decision about what a turn may use. The workspace Draft follows the Tools page switches, a version
        uses its frozen tools, and an evaluation the tools of the Draft or version it tests."""
        if turn.workspace_draft or (turn.evaluation and turn.target.kind == "draft"):
            policy = self.draft_policy(turn.org_id)
        elif turn.target.kind == "version":
            policy = ToolPolicy.frozen(self.retrieval.versions.tools(turn.org_id, turn.target.version))
        else:
            return KNOWLEDGE_ONLY
        if turn.evaluation:
            return policy.in_a_test()
        return policy.on_a_call() if turn.channel in VOICE_CHANNELS else policy

    def definitions(self, org_id, policy: ToolPolicy, keys) -> list:
        """What was approved of these remote operations, and what their connections hold now."""
        live = {item.id: item.definitions for item in self.connectors.catalog(org_id)}
        return [(choice.operation_id, choice.revision, choice.definition, live[choice.connector_id].get(choice.name))
                for choice in policy.remote if choice.operation_id in keys]

    def web_setup(self, org_id, keys) -> list:
        """The limits and allowed websites of the services behind these web tools."""
        catalog = self.web_catalog(org_id)
        providers = {catalog[key.removeprefix("web.")] for key in keys if key.startswith("web.")}
        return [(item["id"], item["limits"], item["restrict_websites"], item["origins"])
                for item in catalog["integrations"] if item["id"] in providers]

    def wait_for_room(self, org_id, stop: Event) -> None:
        """Waits until one more question of an evaluation can make all its real calls within the limit of tests."""
        while (used := self.limiter.used(TEST_LIMIT, org_id)) and used + MAX_CALLS > self.limiter.limit and not stop.wait(1):
            pass

    def draft_policy(self, org_id) -> ToolPolicy:
        settings = self.repository.policy(org_id)
        switches = settings["draft_switches"]
        return ToolPolicy(
            knowledge=switches.get("knowledge", True),
            web=frozenset(WEB_FIELDS),
            web_call_limit=settings["web_call_limit"],
            instructions=settings["instructions"],
            remote=tuple(RemoteChoice(item.id, item.kind, name, revision=item.revision,
                                      instructions=item.instructions.get(name, ""))
                         for item in self.connectors.catalog(org_id) for name in item.enabled),
            # An older release also saved a pause for the web tools under "web".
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
        turn = Turn(org_id, target, pipeline, None, self.retrieval, user_id=user_id)
        return [
            {"name": op.operation_id, "label": op.label or op.name, "description": op.description}
            for factory in registry.python_groups()
            for op in factory(turn, self, "").operations
        ]

    def catalog(self, org_id, user_id):
        catalog = self.web_catalog(org_id)
        switches = catalog.pop("draft_switches")
        catalog["descriptions"] = BUILTIN_DESCRIPTIONS
        return dict(**catalog, knowledge_enabled=switches.get("knowledge", True),
                    python_tools=[dict(**op, enabled=switches.get(op["name"], False))
                                  for op in self.python_tools(org_id, user_id)],
                    connectors=[remote.view(item) for item in self.connectors.catalog(org_id)])

    def instruct(self, org_id, user_id, change):
        if change.name not in BUILTIN_DESCRIPTIONS:
            if not change.name.startswith("python.") or not any(
                change.name == "python." + op["name"] for op in self.python_tools(org_id, user_id)
            ):
                raise ServiceError(404, "Tool not found.")
        self.repository.instruct(org_id, change.name, change.text)

    def saved_secrets(self, org_id) -> list[str]:
        """Every secret of the organization's connections, to refuse a text that holds one."""
        headers = [json.loads(self.providers.decrypt(item.encrypted_headers))
                   for item in self.connectors.catalog(org_id) if item.encrypted_headers]
        return [*(secret for item in headers for secret in remote.credentials(item)),
                *(self.providers.decrypt(key) for key in self.repository.encrypted_keys(org_id))]

    def instruct_remote(self, org_id, identifier, change):
        item = self.connectors.get(org_id, identifier)
        remote.protect_secrets(change.text, remote.credentials(
            json.loads(self.providers.decrypt(item.encrypted_headers)) if item.encrypted_headers else {}))
        self.connectors.instruct(org_id, item, change)

    def switch(self, org_id, user_id, change):
        if change.name != "knowledge" and not any(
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

        check()
        self.limiter.hit("connectors", org_id)
        headers = {name: secret.get_secret_value() for name, secret in body.headers.items()}
        remote.protect_secrets(body.model_dump(exclude={"headers"}), remote.credentials(headers))
        definitions = remote.api_definition(body)
        preview = None
        if body.method == "GET":
            # A write is never sent while connecting.
            (operation,) = definitions.values()
            preview = asyncio.run(remote.api_call(operation, headers, body.sample, check))
        check()
        item = DraftConnector(id=uuid4().hex, revision=uuid4().hex, name=body.name, kind=body.kind, url=body.url,
                              encrypted_headers=self.providers.encrypt(json.dumps(headers)) if headers else None,
                              definitions=definitions, enabled=[])
        self.connectors.add(org_id, item)
        return ConnectionResult(connector=remote.view(item), preview=preview)

    def connect_app(self, org_id, user_id, kind, body, *, replace=False):
        """Connects an app, or gives a connected one a new address or key. Nothing is saved until the app has answered
        with this key."""
        def check():
            self.admin_check(org_id, user_id)

        check()
        app = self.app(kind)
        headers = {"Authorization": "Bearer " + body.api_key.get_secret_value()}
        # An app with one address of its own never takes another.
        url = getattr(app, "URL", None) or body.url
        if not url:
            raise ServiceError(422, "Enter the base URL.")
        remote.protect_secrets(url, remote.credentials(headers))
        reach = self.reach(org_id, app, url, headers, check)
        check()
        item = self.connectors.save_app(org_id, kind, app.NAME, url, app.definitions(url),
                                        self.providers.encrypt(json.dumps(headers)), replace=replace,
                                        enabled=getattr(app, "ON", ()))
        return {"connector": remote.view(item), "preview": {"reach": reach}}

    def check_app(self, org_id, user_id, kind):
        """Tests the saved key, then lists any tools this release added."""
        app = self.app(kind)
        item = next((item for item in self.connectors.catalog(org_id) if item.kind == kind), None)
        if item is None:
            raise ServiceError(404, "Connection not found.")
        reach = self.reach(org_id, app, item.url, json.loads(self.providers.decrypt(item.encrypted_headers)),
                           lambda: self.admin_check(org_id, user_id))
        self.connectors.add_tools(org_id, item.id, app.definitions(item.url))
        return {"reach": reach}

    def confirm_delete(self, pending: PendingDelete, org_id) -> str:
        """Deletes the record on a card its own user pressed the button for, and returns how it ended. Access, the tool
        and the record are checked as they are now."""
        def check():
            self.members.role_in(org_id, pending.user_id)
            return self.connectors.check(org_id, pending.connector_id, pending.operation,
                                         revision=pending.revision, definition=pending.definition)

        item = check()
        definition = pending.definition or item.definitions[pending.operation]
        if not definition.get("confirm"):
            raise ServiceError(409, "This tool is not available here.")
        self.limiter.hit("connectors", org_id)
        headers = json.loads(self.providers.decrypt(item.encrypted_headers))
        sent = False

        def changed():
            nonlocal sent
            sent = True

        try:
            with self.usage.scope(org_id, "version" if pending.definition else "draft"):
                asyncio.run(remote.app_delete(
                    definition, headers, {"id": pending.record_id, "record": pending.record}, check, changed))
        except (ServiceError, TimeoutError) as error:
            # A refusal is an answer: the record is still there. Without one, nobody knows.
            if sent and not isinstance(error, Refused):
                return "unconfirmed"
            if isinstance(error, TimeoutError):
                raise ServiceError(502, "The service took too long to respond. Nothing was deleted.") from None
            raise
        return "deleted"

    @staticmethod
    def app(kind):
        if kind not in APPS:
            raise ServiceError(404, "Integration not found.")
        return APPS[kind]

    def reach(self, org_id, app, url, headers, check):
        async def ask():
            async with asyncio.timeout(15):
                return await app.reach(remote.app_sender(url, headers, check))

        self.limiter.hit("connectors", org_id)
        with self.usage.scope(org_id, "probe"):
            try:
                return asyncio.run(ask())
            except TimeoutError:
                raise ServiceError(502, f"{app.NAME} took too long to respond.") from None

    def update_remote(self, org_id, user_id, identifier, body):
        """Saves an edit without calling the service. A saved secret is never sent to a new address unasked."""
        self.admin_check(org_id, user_id)
        item = self.connectors.get(org_id, identifier)
        if item.kind != "api":
            raise ServiceError(404, "Connection not found.")
        saved = json.loads(self.providers.decrypt(item.encrypted_headers)) if item.encrypted_headers else {}
        if body.keep:
            old, new = urlsplit(item.url), urlsplit(body.url)
            if (old.scheme, old.netloc) != (new.scheme, new.netloc):
                raise ServiceError(422, "Enter the secret headers again for a new address.")
            if not set(body.keep) <= saved.keys():
                raise ServiceError(422, "Enter a value for each new secret header.")
        headers = {name: saved[name] for name in body.keep}
        headers.update({name: secret.get_secret_value() for name, secret in body.headers.items()})
        if len({name.lower() for name in headers}) != len(headers) or len(headers) > 5:
            raise ServiceError(422, "Use up to five secret headers, each once.")
        remote.protect_secrets(body.model_dump(exclude={"headers"}), remote.credentials(headers))
        definitions = remote.api_definition(body.model_copy(update={"headers": headers}))
        item = self.connectors.update(
            org_id, identifier, body.revision, name=body.name, url=body.url, definitions=definitions,
            encrypted_headers=self.providers.encrypt(json.dumps(headers)) if headers else None)
        return remote.view(item)

    def test_knowledge(self, org_id, query):
        """Searches the Draft knowledge as the assistant would, without asking a model to answer."""
        target = Target.draft()
        pipeline = self.retrieval.versions.pipeline(org_id, target)
        self.limiter.hit("page", org_id)
        with self.usage.scope(org_id, "probe"):
            found = self.retrieval.search(org_id, target, pipeline, query, pipeline.top_k)
        return {"results": jsonable_encoder(found)}

    def test_web(self, org_id, provider, capability, value):
        """Runs one web capability of a verified integration. It saves nothing and switches nothing on."""
        with self.usage.scope(org_id, "probe"):
            return {"results": jsonable_encoder(self.execute(org_id, provider, capability, value))}

    def test_remote(self, org_id, user_id, identifier, body):
        """One manual call with the saved definition and secrets, whether or not Draft chat has the tool on."""
        def check():
            self.admin_check(org_id, user_id)
            self.connectors.get(org_id, identifier)

        check()
        self.limiter.hit("connectors", org_id)
        item = self.connectors.get(org_id, identifier)
        name = body.name or (next(iter(item.definitions)) if len(item.definitions) == 1 else "")
        definition = item.definitions.get(name)
        if definition is None:
            raise ServiceError(404, "Tool not found.")
        if definition.get("audience") == "draft":
            raise ServiceError(422, "Try this tool in Draft chat.")
        try:
            args = remote.given(input_model(definition["parameters"]).model_validate(body.args))
        except ValueError:
            raise ServiceError(422, "Enter a value of the right type for every parameter.") from None
        headers = json.loads(self.providers.decrypt(item.encrypted_headers)) if item.encrypted_headers else {}
        if set(headers) != set(definition["request"]["headers"]):
            raise ServiceError(409, "The connection needs credentials.")
        with self.usage.scope(org_id, "probe"):
            if item.kind == "api":
                return asyncio.run(remote.probe(definition, headers, args, check))
            if problem := self.app(item.kind).problem(definition, args):
                raise ServiceError(422, problem)
            return {"sent": {"method": definition["request"]["method"], "url": item.url}, "status": 200, "reply": None,
                    "problem": None, **self.test_app(item, definition, headers, args, body.confirm, check)}

    @staticmethod
    def test_app(item, definition, headers, args, confirmed, check):
        """Runs an app's operation as the assistant would. A delete first returns the record it found, and goes on only
        when the same record is sent back."""
        sent = False

        def changed():
            nonlocal sent
            sent = True

        try:
            shared = asyncio.run(remote.app_call(definition, headers, args, check, changed))
            found = definition.get("confirm") and shared.get("confirm")
            if not found:
                return {"shared": shared}
            if confirmed is None:
                return {"shared": None, "confirm": found["record"]}
            if found["record"] != confirmed:
                raise ServiceError(409, "This record changed. Nothing was deleted. Run the test again to see it as it is now.")
            asyncio.run(remote.app_delete(definition, headers, found, check, changed))
            return {"shared": {"deleted": True, "record": found["record"]}}
        except (ServiceError, TimeoutError) as error:
            # A refusal is an answer: nothing changed. Without one, nobody knows.
            if sent and not isinstance(error, Refused):
                raise ServiceError(502, f"{item.name} did not confirm this. Check the record there before you try again.") from None
            if isinstance(error, TimeoutError):
                raise ServiceError(502, "The service took too long to respond.") from None
            raise

    def replace_credentials(self, org_id, user_id, identifier, body):
        """Only the secrets change, so switches and the versions that froze this operation stay as they are."""
        self.admin_check(org_id, user_id)
        item = self.connectors.get(org_id, identifier)
        if item.kind != "api":
            raise ServiceError(404, "Connection not found.")
        headers = {name: secret.get_secret_value() for name, secret in body.headers.items()}
        (operation,) = item.definitions.values()
        if not headers or set(headers) != set(operation["request"]["headers"]):
            raise ServiceError(422, "Enter a new value for each secret header of this connection.")
        remote.protect_secrets([item.name, item.url, item.definitions], remote.credentials(headers))
        self.connectors.replace_credentials(org_id, identifier, self.providers.encrypt(json.dumps(headers)))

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
                    "tools": adapter.operations,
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
        for field in (*WEB_FIELDS, "provider"):
            if changes.get(field) is not None:
                adapter = self.provider(changes[field])
                if field in WEB_FIELDS and field not in adapter.operations:
                    raise ServiceError(422, f"{adapter.name} does not offer this tool.")
        self.repository.set_policy(org_id, changes)

    def configure(self, org_id, name, body=None):
        self.provider(name)
        encrypted = self.providers.encrypt(body.api_key.get_secret_value()) if body and body.api_key else None
        changes = body.model_dump(exclude={"api_key"}, exclude_unset=True) if body else None
        self.repository.configure(org_id, name, changes, encrypted)

    def scrape(self, org_id, name, url, events=None):
        return self.execute(org_id, name, "scraper", url, events=events)

    def execute(self, org_id, name, capability, value, *, freshness=None, events=None, stopped=None, check_caller=None,
                counted="page"):
        """`counted` is the limit this call counts under."""
        if capability not in WEB_FIELDS:
            raise ServiceError(422, "Unknown web tool.")
        adapter = self.provider(name)
        def snapshot():
            return self.repository.credentials(org_id, name, capability=capability, with_limits=True)

        encrypted, origins, limits = snapshot()
        self.limiter.hit(counted, org_id)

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
