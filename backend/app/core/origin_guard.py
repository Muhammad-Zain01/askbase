import re
from urllib.parse import urlsplit

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.security import digest_of

LOOPBACK = ("127.0.0.1", "localhost", "::1")


def own_loopback_origin(request: Request, origin: str) -> bool:
    """The page came from this same installation opened on the machine itself, such as http://127.0.0.1:8000. Only a
    loopback host counts, so a domain that resolves to this machine (DNS rebinding) is still another website."""
    own = f"{request.url.scheme}://{request.url.netloc}"
    return origin == own and urlsplit(own).hostname in LOOPBACK


def install_origin_guard(app, public_url: str):
    """On a published instance, refuses writes whose Origin is another website. The public address and the
    installation's own loopback address are both this site. The session cookie is SameSite=Lax as well, so this is a
    second wall, not the only one."""
    if not public_url:
        return

    @app.middleware("http")
    async def guard(request: Request, call_next):
        origin = request.headers.get("origin")
        if (request.url.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS")
                and origin and origin != public_url and not own_loopback_origin(request, origin)
                and not request.url.path.startswith("/api/v1/public/")
                and request.url.path != "/api/v1/responses" and not request.url.path.startswith("/api/v1/responses/")):
            return JSONResponse(status_code=403, content={"detail": "This origin cannot call AskBase."})
        return await call_next(request)


def review_proof(request: Request, public_url: str, *, public=False):
    """Only a same-origin browser can opt in to review. Never pass its raw nonce to the agent."""
    origin = request.headers.get("origin")
    nonce = request.headers.get("x-askbase-review", "")
    if (not origin or not re.fullmatch("[a-f0-9]{64}", nonce)
            or not (origin == public_url or own_loopback_origin(request, origin))):
        return None
    session = "" if public else request.cookies.get("askbase_session", "")
    return digest_of(origin + "/" + nonce + "/" + session)
