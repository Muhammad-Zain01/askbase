"""One endpoint, one validated DNS result and a bounded response budget per remote operation. A request is sent once:
nothing here retries, and a redirect is passed back to the caller, which may follow it for a GET and nothing else."""

import asyncio
import json
import logging
from collections.abc import Callable
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass

import httpx

from app.core.errors import ServiceError
from app.schemas.usage import Operation, Provider
from app.services.usage_service import measure_async
from app.services.website_crawler import public_addresses
from app.tools.local_services import local_address

# The SDK logs session IDs and malformed replies. HTTPX logs URL query values.
_private = ContextVar("private_tool_io", default=False)
for _name in (None, "client", "httpx"):
    logging.getLogger(_name).addFilter(lambda record: not _private.get())


@dataclass
class ResponseBudget:
    """Shared across every hop of one operation."""
    remaining: int = 512 * 1024


@dataclass
class Attempt:
    """What became of one write. `changed`: it left and the service may have acted on it. `status`: the answer."""

    changed: bool = False
    status: int = 0
    # Called right before the write leaves. When it raises, nothing is sent.
    begin: Callable[[], None] | None = None


class LimitedStream(httpx.AsyncByteStream):
    def __init__(self, stream, transport):
        self.stream = stream
        self.transport = transport

    async def __aiter__(self):
        async for chunk in self.stream:
            self.transport.budget.remaining -= len(chunk)
            if self.transport.budget.remaining < 0:
                raise httpx.ProtocolError("Response limit exceeded.")
            yield chunk

    async def aclose(self):
        await self.stream.aclose()


class PinnedTransport(httpx.AsyncBaseTransport):
    def __init__(self, endpoint: httpx.URL, address: str, check, redirects: bool, attempt: Attempt | None,
                 budget: ResponseBudget, usage: tuple[Provider, Operation] | None):
        self.usage = usage
        self.attempt = attempt
        self.redirects = redirects
        self.endpoint = endpoint
        self.address = address
        self.check = check
        self.transport = httpx.AsyncHTTPTransport(trust_env=False)
        self.budget = budget
        self.requests = 0

    async def handle_async_request(self, request):
        self.requests += 1
        if self.requests > 12 or request.url.copy_with(query=None) != self.endpoint.copy_with(query=None):
            raise httpx.ProtocolError("Unexpected outbound request.")
        self.check()
        # Preserve the original Host header and TLS hostname while dialing the checked IP.
        pinned = httpx.Request(
            request.method,
            request.url.copy_with(host=self.address),
            headers=request.headers,
            stream=request.stream,
            extensions={**request.extensions, "sni_hostname": self.endpoint.host},
        )
        pinned.headers["accept-encoding"] = "identity"
        provider, operation = self.usage or ("api", "api_get" if request.method == "GET" else "api_write")
        async with measure_async(provider, operation) as dispatch:
            response = await self.send(pinned)
            if dispatch:
                dispatch.response(response.status_code)
        if (
            (response.is_redirect and not self.redirects)
            or response.headers.get("content-encoding", "identity").lower() != "identity"
            or (response.is_stream_consumed and len(response.content) > self.budget.remaining)
        ):
            await response.aclose()
            raise httpx.ProtocolError("Unexpected response.")
        if response.is_stream_consumed:
            self.budget.remaining -= len(response.content)
        else:
            response.stream = LimitedStream(response.stream, self)
        return response

    async def send(self, request):
        attempt = self.attempt
        if not attempt:
            return await self.transport.handle_async_request(request)
        if attempt.begin:
            attempt.begin()
        attempt.changed = True
        try:
            response = await self.transport.handle_async_request(request)
        except (httpx.ConnectError, httpx.ConnectTimeout):
            # Never connected, so nothing was sent.
            attempt.changed = False
            raise
        attempt.status = response.status_code
        if 400 <= response.status_code < 500:
            attempt.changed = False  # The service refused it.
        return response

    async def aclose(self):
        await self.transport.aclose()


def service_addresses(url: str) -> list[str]:
    local = local_address(url)
    return [local] if local else public_addresses(httpx.URL(url).host, 443)


@asynccontextmanager
async def outbound(
    url: str, token: str | None, check, *, headers: dict[str, str] | None = None, redirects: bool = False,
    attempt: Attempt | None = None, budget: ResponseBudget | None = None, timeout: float = 15,
    usage: tuple[Provider, Operation] | None = None, resolve: Callable[[str], list[str]] | None = None,
):
    """`timeout` covers the whole request. `usage` names it in the ledger when it is not a Custom API's. `resolve`
    replaces the rule for which addresses may be dialed. Only Langfuse has its own."""
    marker = _private.set(True)
    try:
        async with asyncio.timeout(timeout):
            endpoint = httpx.URL(url)
            addresses = await asyncio.to_thread(resolve or service_addresses, url)
            sent = {**(headers or {}), **({"Authorization": "Bearer " + token} if token else {})}
            yield httpx.AsyncClient(
                transport=PinnedTransport(endpoint, addresses[0], check, redirects, attempt, budget or ResponseBudget(), usage),
                headers=sent,
                timeout=httpx.Timeout(8, read=max(8, timeout)),
                trust_env=False,
                follow_redirects=False,
            )
    except ServiceError:
        raise
    except (httpx.HTTPError, OSError, ValueError, RuntimeError, ExceptionGroup):
        # SDK task groups may bundle upstream errors and request bodies in exceptions.
        raise ServiceError(
            502, "Could not use this service. Check the endpoint, permissions and response format."
        ) from None
    finally:
        _private.reset(marker)
