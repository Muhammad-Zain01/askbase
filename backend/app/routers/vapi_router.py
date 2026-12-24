"""Vapi's Custom LLM address. Vapi adds /chat/completions to the URL an admin pastes."""
import asyncio

from fastapi import APIRouter, Request

from app.core.errors import ServiceError
from app.http_providers import VapiControllerDep, VapiKeyDep

router = APIRouter(prefix="/api/v1/vapi", tags=["Vapi"])

MAX_BODY = 2 * 1024 * 1024


async def bounded(request: Request) -> bytes:
    body = bytearray()
    async for part in request.stream():
        body += part
        if len(body) > MAX_BODY:
            raise ServiceError(413, "The request is too large.")
    return bytes(body)


@router.post("/chat/completions")
async def answer_call(request: Request, access: VapiKeyDep, controller: VapiControllerDep):
    """The body is read here, after the key was checked. A declared body would be read first."""
    begun = asyncio.get_running_loop().time()
    return await controller.respond(access, await bounded(request), begun)
