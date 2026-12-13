from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.repositories.tool_repository import ToolRepository
from app.tools.scrapers import ContextDev, Firecrawl

# Registered providers supply a display name and a single-page adapter.
SCRAPERS = {"firecrawl": Firecrawl(), "contextdev": ContextDev()}


class ToolService:
    def __init__(self, providers, redis_url):
        self.limiter = RateLimiter(redis_url, 20, message="Too many page reads. Wait a minute.")
        self.providers = providers
        self.repository = ToolRepository(providers.engine)

    @staticmethod
    def provider(name):
        if name not in SCRAPERS:
            raise ServiceError(404, "Integration not found.")
        return SCRAPERS[name]

    def catalog(self, org_id):
        connections = self.repository.connections(org_id)
        settings = self.repository.policy(org_id)
        return dict(
            workspace_activity=settings["workspace_activity"],
            visitor_activity=settings["visitor_activity"],
            scraper=settings["scraper"],
            integrations=[
                dict(
                    id=name,
                    name=adapter.name,
                    connected=name in connections,
                    origins=connections.get(name, {}).get("origins", []),
                    tested_at=connections.get(name, {}).get("tested_at"),
                    verified=connections.get(name, {}).get("verified", False),
                )
                for name, adapter in SCRAPERS.items()
            ],
        )

    def update(self, org_id, changes):
        if changes.get("scraper") is not None:
            self.provider(changes["scraper"])
        self.repository.set_policy(org_id, changes)

    def configure(self, org_id, name, body=None):
        self.provider(name)
        encrypted = self.providers.encrypt(body.api_key.get_secret_value()) if body and body.api_key else None
        self.repository.configure(org_id, name, body.origins if body else None, encrypted)

    def scrape(self, org_id, name, url, events=None):
        adapter = self.provider(name)
        encrypted, origins = self.repository.credentials(org_id, name)
        self.limiter.hit("page", org_id)

        def check_access():
            # Stop or a changed connection during DNS, robots or page checks must prevent a paid call.
            if events:
                events.check()
            if self.repository.credentials(org_id, name) != (encrypted, origins):
                raise ServiceError(409, "This integration changed. Try again.")

        return adapter.scrape(self.providers.decrypt(encrypted), url, origins, before_request=check_access)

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
