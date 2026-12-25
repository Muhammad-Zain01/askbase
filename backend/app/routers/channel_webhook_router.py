from fastapi import APIRouter, Request, Response
from starlette.concurrency import run_in_threadpool

from app.core.errors import ServiceError
from app.http_providers import ChannelControllerDep

# What a provider calls, with no sign-in: authorized by the signature of the channel's own secret.
router = APIRouter(prefix="/api/v1/channels", tags=["Channels"])
# Slack sends a few kilobytes. Meta puts up to 3 MB of messages in one request.
MAX_WEBHOOK_BYTES = 3 * 1024 * 1024 + 64 * 1024
TOO_LARGE = "The request is too large."


async def bounded_body(request: Request) -> bytes:
    """The raw body, refused as soon as it is too large instead of after all of it is in memory."""
    length = request.headers.get("content-length", "")
    if length.isascii() and length.isdigit() and int(length) > MAX_WEBHOOK_BYTES:
        raise ServiceError(413, TOO_LARGE)
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_WEBHOOK_BYTES:
            raise ServiceError(413, TOO_LARGE)
    return bytes(body)


@router.get("/{channel_id}/webhook")
def handshake(channel_id: str, request: Request, controller: ChannelControllerDep):
    """Meta checks an address before it uses it. A refusal is the same for a wrong token and an unknown channel."""
    try:
        return Response(controller.handshake(channel_id, request.query_params), media_type="text/plain")
    except ServiceError:
        return Response(status_code=403)


@router.post("/{channel_id}/webhook")
async def webhook(channel_id: str, request: Request, controller: ChannelControllerDep):
    body = await bounded_body(request)
    answer = await run_in_threadpool(controller.webhook, channel_id, request.headers, body)
    return Response(answer, media_type="text/xml") if isinstance(answer, str) else answer
