from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.models.tools import WEB_FIELDS
from app.services.document_tool_service import DocumentToolService
from app.services.member_service import MemberService
from app.repositories.tool_repository import ToolRepository
from app.schemas.web import WebLimits
from app.tools.runtime import MAX_CALLS
from app.tools.scrapers import ContextDev, Firecrawl

# Each provider implements the same server-authorized web capabilities.
WEB_MAXIMA = {k: v["maximum"] for k, v in WebLimits.model_json_schema()["properties"].items()}
SCRAPERS = {"firecrawl": Firecrawl(), "contextdev": ContextDev()}


class ToolService:
    def __init__(self, providers, repository: ToolRepository, members: MemberService, limiter: RateLimiter,
                 documents: DocumentToolService):
        self.documents = documents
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

    def catalog(self, org_id):
        connections = self.repository.connections(org_id)
        settings = self.repository.policy(org_id)
        return dict(
            **settings,
            integrations=[
                dict(
                    id=name,
                    maxima=WEB_MAXIMA, max_calls=MAX_CALLS,
                    name=adapter.name,
                    connected=name in connections,
                    limits=connections.get(name, {}).get("limits", WebLimits().model_dump()),
                    saved_capabilities=connections.get(name, {}).get("saved_capabilities", []),
                    origins=connections.get(name, {}).get("origins", []),
                    restrict_websites=connections.get(name, {}).get("restrict_websites", False),
                    tested_at=connections.get(name, {}).get("tested_at"),
                    verified=connections.get(name, {}).get("verified", False),
                )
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
