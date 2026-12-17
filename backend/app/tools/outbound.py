"""One endpoint, one validated DNS result and a bounded response budget per remote operation."""

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from contextvars import ContextVar

import httpx

from app.core.errors import ServiceError
from app.services.usage_service import measure_async
from app.services.website_crawler import public_addresses

# The SDK logs session IDs and malformed replies. HTTPX logs URL query values.
_private = ContextVar("private_tool_io", default=False)
for _name in (None, "mcp.client.streamable_http", "mcp.shared.session", "client", "httpx"):
    logging.getLogger(_name).addFilter(lambda record: not _private.get())


class LimitedStream(httpx.AsyncByteStream):
    def __init__(self, stream, transport):
        self.stream = stream
        self.transport = transport

    async def __aiter__(self):
        async for chunk in self.stream:
            self.transport.remaining -= len(chunk)
            if self.transport.remaining < 0:
                raise httpx.ProtocolError("Response limit exceeded.")
            yield chunk

    async def aclose(self):
        await self.stream.aclose()


class PinnedTransport(httpx.AsyncBaseTransport):
    def __init__(self, endpoint: httpx.URL, address: str, check, mcp: bool):
        self.mcp = mcp
        self.endpoint = endpoint
        self.address = address
        self.check = check
        self.transport = httpx.AsyncHTTPTransport(trust_env=False)
        self.remaining = 512 * 1024
        self.requests = 0

    async def handle_async_request(self, request):
        self.requests += 1
        if self.requests > 12 or request.url.copy_with(query=None) != self.endpoint:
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
        provider, operation = "api", "api_get"
        if self.mcp:
            provider, operation = "mcp", "mcp_discover"
            if request.method == "POST" and json.loads(request.content).get("method") == "tools/call":
                operation = "mcp_call"
        async with measure_async(provider, operation) as dispatch:
            response = await self.transport.handle_async_request(pinned)
            if dispatch:
                dispatch.response(response.status_code)
        if (
            response.is_redirect
            or response.headers.get("content-encoding", "identity").lower() != "identity"
            or (response.is_stream_consumed and len(response.content) > self.remaining)
        ):
            await response.aclose()
            raise httpx.ProtocolError("Unexpected response.")
        if response.is_stream_consumed:
            self.remaining -= len(response.content)
        else:
            response.stream = LimitedStream(response.stream, self)
        return response

    async def aclose(self):
        await self.transport.aclose()


@asynccontextmanager
async def outbound(url: str, token: str | None, check, *, mcp: bool = False):
    marker = _private.set(True)
    try:
        async with asyncio.timeout(15):
            endpoint = httpx.URL(url)
            addresses = await asyncio.to_thread(public_addresses, endpoint.host, 443)
            headers = {"Authorization": "Bearer " + token} if token else {}
            yield httpx.AsyncClient(
                transport=PinnedTransport(endpoint, addresses[0], check, mcp),
                headers=headers,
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
