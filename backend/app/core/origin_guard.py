from fastapi import Request
from fastapi.responses import JSONResponse


def install_origin_guard(app, public_url: str):
    """On a published instance, refuses writes whose Origin is another website. The session cookie is SameSite=Lax
    as well, so this is a second wall, not the only one."""
    if not public_url:
        return

    @app.middleware("http")
    async def guard(request: Request, call_next):
        origin = request.headers.get("origin")
        if (request.url.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS")
                and origin and origin != public_url and not request.url.path.startswith("/api/v1/public/")
                and request.url.path != "/api/v1/responses" and not request.url.path.startswith("/api/v1/responses/")):
            return JSONResponse(status_code=403, content={"detail": "This origin cannot call AskBase."})
        return await call_next(request)
