"""Bounded Streamable HTTP. One POST per request, no background stream or resumption."""
import json
from contextlib import asynccontextmanager

from mcp import types
from pydantic import ValidationError

from app.core.errors import ServiceError
from app.tools.outbound import outbound


def invalid():
    return ServiceError(502, "The MCP server returned an invalid or unsupported response.")


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise invalid()
    return result


def decode(data):
    try:
        return json.loads(data, object_pairs_hook=unique, parse_constant=lambda _: (_ for _ in ()).throw(invalid()))
    except (ValueError, RecursionError):
        raise invalid() from None


async def events(response):
    lines = []
    async for line in response.aiter_lines():
        if line.startswith("data:"):
            lines.append(line[5:].lstrip(" "))
        if not line and lines:
            yield decode("\n".join(lines))
            lines = []


async def messages(response):
    kind = response.headers.get("content-type", "").split(";")[0].strip().lower()
    if kind == "application/json":
        yield decode(await response.aread())
    elif kind == "text/event-stream":
        async for event in events(response):
            yield event
    else:
        raise invalid()


class Session:
    def __init__(self, client, url):
        self.client = client
        self.url = url
        self.counter = 0
        self.headers = {"Accept": "application/json, text/event-stream"}

    async def post(self, method, params=None, *, notify=False):
        self.counter += 1
        packet = dict(jsonrpc="2.0", method=method)
        if not notify:
            packet["id"] = self.counter
        if params is not None:
            packet["params"] = params
        self.client.cookies.clear()
        async with self.client.stream("POST", self.url, json=packet, headers=self.headers) as response:
            response.raise_for_status()
            if notify:
                if response.status_code not in (200, 202, 204):
                    raise invalid()
                return
            if method == "initialize" and (sid := response.headers.get("mcp-session-id")):
                if len(sid) > 256 or not all("!" <= c <= "~" for c in sid):
                    raise invalid()
                self.headers["Mcp-Session-Id"] = sid
            async for msg in messages(response):
                if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0":
                    raise invalid()
                if "method" in msg:
                    if "id" not in msg and msg["method"] in ("notifications/progress", "notifications/message"):
                        continue
                    raise invalid()
                if (type(msg.get("id")) is not int or msg["id"] != self.counter
                        or "error" in msg or not isinstance(msg.get("result"), dict)):
                    raise invalid()
                return msg["result"]
            raise invalid()

    async def initialize(self):
        result = await self.post("initialize", dict(protocolVersion="2025-11-25", capabilities={},
                                                   clientInfo={"name": "AskBase", "version": "1"}))
        version = result.get("protocolVersion")
        if version not in ("2025-03-26", "2025-06-18", "2025-11-25") or not isinstance(
                result.get("capabilities"), dict) or "tools" not in result["capabilities"]:
            raise invalid()
        self.headers["MCP-Protocol-Version"] = version
        await self.post("notifications/initialized", notify=True)

    async def list_tools(self, cursor):
        result = await self.post("tools/list", {"cursor": cursor} if cursor else {})
        if not isinstance(result.get("tools"), list) or result.get("nextCursor") is not None and (
                not isinstance(result["nextCursor"], str) or not 1 <= len(result["nextCursor"]) <= 2048):
            raise invalid()
        return result

    async def call_tool(self, name, arguments):
        raw = await self.post("tools/call", {"name": name, "arguments": arguments})
        if ("structuredContent" in raw and not isinstance(raw["structuredContent"], dict)
                or raw.get("isError", False) is not False):
            raise invalid()
        try:
            return types.CallToolResult.model_validate(raw, strict=True)
        except ValidationError:
            raise invalid() from None


@asynccontextmanager
async def mcp_session(url, token, check, headers=None):
    async with outbound(url, token, check, headers=headers, mcp=True) as client, client:
        session = Session(client, url)
        await session.initialize()
        yield session
