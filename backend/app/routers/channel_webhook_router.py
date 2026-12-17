from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from app.core.errors import ServiceError
from app.http_providers import ChannelControllerDep

# What a provider calls, with no sign-in: authorized by the signature of the channel's own secret.
router = APIRouter(prefix="/api/v1/channels", tags=["Channels"])
# Slack sends a few kilobytes. Anything larger is not an event.
MAX_WEBHOOK_BYTES = 256 * 1024


@router.post("/{channel_id}/webhook")
async def webhook(channel_id: str, request: Request, controller: ChannelControllerDep):
    body = await request.body()
    if len(body) > MAX_WEBHOOK_BYTES:
        raise ServiceError(413, "The request is too large.")
    return await run_in_threadpool(controller.webhook, channel_id, request.headers, body)
