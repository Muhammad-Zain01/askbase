from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.models.tools import WEB_FIELDS
from app.repositories.auth_repository import MemberRepository
from app.repositories.tool_repository import ToolRepository
from app.schemas.web import WebLimits
from app.tools.scrapers import ContextDev, Firecrawl

# Each provider implements the same server-authorized web capabilities.
SCRAPERS = {"firecrawl": Firecrawl(), "contextdev": ContextDev()}


class ToolService:
    def __init__(self, providers, redis_url):
        self.limiter = RateLimiter(redis_url, 20, message="Too many web requests. Wait a minute.")
        self.providers = providers
        self.repository = ToolRepository(providers.engine)
        self.members = MemberRepository(providers.engine)

    def check_member(self, turn):
        if not turn.user_id or not self.members.role_of(turn.org_id, turn.user_id):
            raise ServiceError(404, "Organization not found.")

    @staticmethod
    def provider(name):
        if name not in SCRAPERS:
            raise ServiceError(404, "Integration not found.")
        return SCRAPERS[name]

    def catalog(self, org_id):
        connections = self.repository.connections(org_id)
        settings = self.repository.policy(org_id)
        return dict(
            **settings,
            integrations=[
                dict(
                    id=name,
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

    def test(self, org_id, name, url):
        adapter = self.provider(name)
        self.limiter.hit("page", org_id)
        snapshot = self.repository.credentials(org_id, name, testing=True)
        encrypted, origins = snapshot
        try:
            adapter.scrape(self.providers.decrypt(encrypted), url, origins)
        except ServiceError:
            self.repository.record_test(org_id, name, snapshot, False)
            raise
        self.repository.record_test(org_id, name, snapshot, True)
