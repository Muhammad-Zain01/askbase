from urllib.parse import urlsplit

from fastapi import Request
from fastapi.responses import JSONResponse

LOOPBACK = ("127.0.0.1", "localhost", "::1")


def own_loopback_origin(request: Request, origin: str) -> bool:
    """The page came from this same installation opened on the machine itself, such as http://127.0.0.1:8000. Only a
    loopback host counts, so a domain that resolves to this machine (DNS rebinding) is still another website."""
    own = f"{request.url.scheme}://{request.url.netloc}"
    return origin == own and urlsplit(own).hostname in LOOPBACK


def own_origin(request: Request, origin: str, public_url: str) -> bool:
    return bool(public_url) and origin == public_url or own_loopback_origin(request, origin)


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
                and origin and not own_origin(request, origin, public_url)
                and not request.url.path.startswith("/api/v1/public/")
                and request.url.path != "/api/v1/responses" and not request.url.path.startswith("/api/v1/responses/")):
            return JSONResponse(status_code=403, content={"detail": "This origin cannot call AskBase."})
        return await call_next(request)
