import asyncio
import base64
import socket
from urllib.parse import urlsplit

from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.roles import at_least
from app.models.observability import LangfuseConnection
from app.repositories.observability_repository import SECRET_AGAIN, ObservabilityRepository
from app.repositories.provider_repository import ProviderRepository
from app.schemas.observability import LangfuseInput, LangfuseKeys, LangfuseView
from app.services.member_service import MemberService
from app.services.website_crawler import public_addresses
from app.tools.outbound import outbound
from app.tools.remote import protect_secrets

TEST_SECONDS = 10
PRIVATE = ("AskBase cannot use this address. Use a public HTTPS address, or ask whoever runs this installation to add it "
           "to ASKBASE_LANGFUSE_ORIGINS.")
UNREACHABLE = "Langfuse did not answer at this address in time. Check that it is running and does not redirect."
REFUSED = "Langfuse refused these keys. Check both keys, and that they belong to this region or server."
UNRECOGNIZED = "This address did not answer like Langfuse. Enter the base URL you open Langfuse with."


def authorization(public_key: str, secret_key: str) -> dict[str, str]:
    return {"Authorization": "Basic " + base64.b64encode(f"{public_key}:{secret_key}".encode()).decode()}


class ObservabilityService:
    """An organization's Langfuse connection. The secret is never returned."""

    def __init__(self, repository: ObservabilityRepository, providers: ProviderRepository, members: MemberService,
                 limiter: RateLimiter, origins: frozenset[str]):
        self.repository = repository
        self.providers = providers
        self.members = members
        self.limiter = limiter
        # Servers the operator approved. They may use HTTP, a custom port or a private address.
        self.origins = origins

    def addresses(self, url: str) -> list[str]:
        """Where a Langfuse address may be dialed. `outbound` pins the first one."""
        parts = urlsplit(url)
        if f"{parts.scheme}://{parts.netloc}" in self.origins:
            found = {result[4][0] for result in socket.getaddrinfo(parts.hostname, parts.port, type=socket.SOCK_STREAM)}
            # A server on this computer or in Docker often listens on IPv4 only.
            return sorted(found, key=lambda address: (":" in address, address))
        if parts.scheme != "https" or parts.port not in (None, 443):
            raise ServiceError(422, PRIVATE)
        try:
            return public_addresses(parts.hostname, 443)
        except ServiceError:
            raise ServiceError(422, PRIVATE) from None

    def view(self, org_id: str) -> LangfuseView | None:
        item = self.repository.get(org_id)
        return self.shown(item) if item else None

    @staticmethod
    def shown(item: LangfuseConnection) -> LangfuseView:
        return LangfuseView.model_validate(item, from_attributes=True)

    def save(self, org_id: str, user_id: str, body: LangfuseInput) -> LangfuseView:
        """Tests new keys before saving them. The switches alone never contact Langfuse, so sending can always be
        turned off."""
        tested = None
        if body.secret_key:
            project = self.test(org_id, user_id, body)
            tested = self.providers.encrypt(body.secret_key.get_secret_value()), project
        item = self.repository.save(org_id, body.base_url, body.public_key, enabled=body.enabled,
                                    include_content=body.include_content, tested=tested)
        return self.shown(item)

    def delete(self, org_id: str) -> None:
        self.repository.delete(org_id)

    def secret(self, org_id: str, body: LangfuseKeys) -> str:
        if body.secret_key:
            return body.secret_key.get_secret_value()
        item = self.repository.get(org_id)
        if item is None or (item.base_url, item.public_key) != (body.base_url, body.public_key):
            raise ServiceError(422, SECRET_AGAIN)
        return self.providers.decrypt(item.encrypted_secret)

    def test(self, org_id: str, user_id: str, body: LangfuseKeys) -> str:
        """The name of the project these keys open. Nothing is saved."""
        def check():
            if not at_least(self.members.role_in(org_id, user_id), "admin"):
                raise ServiceError(403, "This needs the admin role in this organization.")

        secret = self.secret(org_id, body)
        self.limiter.hit("observability", org_id)
        name = asyncio.run(self.project(body.base_url, body.public_key, secret, check))
        check()
        return name

    async def project(self, base_url: str, public_key: str, secret: str, check) -> str:
        url = base_url + "/api/public/projects"
        try:
            async with outbound(url, None, check, headers=authorization(public_key, secret), timeout=TEST_SECONDS,
                                resolve=self.addresses) as client, client:
                response = await client.get(url)
        except ServiceError as error:
            if error.status_code == 502:
                raise ServiceError(502, UNREACHABLE) from None
            raise
        if response.status_code in (401, 403):
            raise ServiceError(422, REFUSED)
        if response.status_code >= 500:
            raise ServiceError(502, "Langfuse reported a problem of its own. Try again shortly.")
        try:
            name = response.json()["data"][0]["name"]
        except (ValueError, LookupError, TypeError):
            name = None
        if response.status_code != 200 or not isinstance(name, str) or not name.strip():
            raise ServiceError(422, UNRECOGNIZED)
        protect_secrets(name, [secret])
        return name.strip()[:200]
