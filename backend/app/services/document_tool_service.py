from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.repositories.document_connection_repository import DocumentConnectionRepository
from app.repositories.provider_repository import ProviderRepository
from app.tools.document_sources import SOURCES, DocumentSource, Found


class DocumentToolService:
    """Connections to the team's document services, and the only path from a chat turn to their content."""

    def __init__(self, providers: ProviderRepository, repository: DocumentConnectionRepository, limiter: RateLimiter):
        self.providers = providers
        self.repository = repository
        self.limiter = limiter

    @staticmethod
    def source(name: str) -> DocumentSource:
        if name not in SOURCES:
            raise ServiceError(404, "Integration not found.")
        return SOURCES[name]

    def catalog(self, org_id: str) -> list[dict]:
        saved = self.repository.list(org_id)
        return [{"id": name, "name": source.name, "connected": name in saved,
                 "enabled": name in saved and saved[name]["enabled"],
                 "account": saved[name]["account"] if name in saved else None}
                for name, source in SOURCES.items()]

    def connect(self, org_id: str, name: str, key: str | None) -> dict:
        """Tests a new or the saved key, then stores it and turns the tool on. A failed test changes nothing."""
        source = self.source(name)
        encrypted = self.providers.encrypt(key) if key else self.repository.key(org_id, name)
        if encrypted is None:
            raise ServiceError(422, "Enter a key for this integration.")
        self.limiter.hit("documents", org_id)
        account, has_documents = source.verify(key or self.providers.decrypt(encrypted))
        self.repository.save(org_id, name, encrypted, account)
        return {"account": account, "has_documents": has_documents}

    def disable(self, org_id: str, name: str) -> None:
        self.source(name)
        self.repository.disable(org_id, name)

    def disconnect(self, org_id: str, name: str) -> None:
        self.source(name)
        self.repository.delete(org_id, name)

    def active(self, org_id: str) -> dict[str, str]:
        """Enabled providers, with the time that identifies the connection a turn was given."""
        return {name: item["tested_at"] for name, item in self.repository.list(org_id).items()
                if item["enabled"] and name in SOURCES}

    def check(self, org_id: str, name: str, tested_at: str) -> None:
        self.repository.active_key(org_id, name, tested_at)

    def search(self, org_id: str, name: str, tested_at: str, query: str) -> list[Found]:
        return self.source(name).search(self._key(org_id, name, tested_at), query)

    def read(self, org_id: str, name: str, tested_at: str, document: Found) -> str:
        return self.source(name).read(self._key(org_id, name, tested_at), document)

    def _key(self, org_id: str, name: str, tested_at: str) -> str:
        encrypted = self.repository.active_key(org_id, name, tested_at)
        self.limiter.hit("documents", org_id)
        return self.providers.decrypt(encrypted)
