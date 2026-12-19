"""One endpoint, one validated DNS result and a bounded response budget per remote operation. A request is sent once:
nothing here retries, and a redirect is passed back to the caller, which may follow it for a GET and nothing else."""

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass

import httpx

from app.core.errors import ServiceError
from app.services.usage_service import measure_async
from app.services.website_crawler import public_addresses

# The SDK logs session IDs and malformed replies. HTTPX logs URL query values.
_private = ContextVar("private_tool_io", default=False)
for _name in (None, "mcp.client.streamable_http", "mcp.shared.session", "client", "httpx"):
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
    def __init__(self, endpoint: httpx.URL, address: str, check, mcp: bool, redirects: bool, attempt: Attempt | None,
                 budget: ResponseBudget, gateway_operation=None):
        self.gateway_operation = gateway_operation
        self.attempt = attempt
        self.mcp = mcp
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
        provider, operation = "api", "api_get" if request.method == "GET" else "api_write"
        if self.mcp:
            provider, operation = "mcp", "mcp_discover"
            if request.method == "POST" and json.loads(request.content).get("method") == "tools/call":
                operation = "mcp_call"
        if self.gateway_operation:
            provider, operation = "supabase", self.gateway_operation
        async with measure_async(provider, operation) as dispatch:
            if self.gateway_operation:
                self.check()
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


@asynccontextmanager
async def outbound(
    url: str, token: str | None, check, *, mcp: bool = False, headers: dict[str, str] | None = None, redirects: bool = False,
    attempt: Attempt | None = None, budget: ResponseBudget | None = None, gateway_operation=None,
):
    marker = _private.set(True)
    try:
        async with asyncio.timeout(15):
            endpoint = httpx.URL(url)
            addresses = await asyncio.to_thread(public_addresses, endpoint.host, 443)
            sent = {**(headers or {}), **({"Authorization": "Bearer " + token} if token else {})}
            yield httpx.AsyncClient(
                transport=PinnedTransport(endpoint, addresses[0], check, mcp, redirects, attempt, budget or ResponseBudget(), gateway_operation),
                headers=sent,
                timeout=8,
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
