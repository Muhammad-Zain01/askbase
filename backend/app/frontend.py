from pathlib import Path

from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.core.errors import ServiceError
from app.http_providers import ChannelControllerDep


def serve_frontend(app, dist: Path):
    if not (dist / "index.html").is_file():
        return
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="frontend-assets")

    def page(frame_ancestors: str) -> FileResponse:
        # Never cached: a browser holding an old copy would keep applying an old list of allowed websites.
        headers = {"Content-Security-Policy": f"frame-ancestors {frame_ancestors}", "Cache-Control": "no-store"}
        return FileResponse(dist / "index.html", headers=headers)

    @app.get("/a/{channel_id}", include_in_schema=False)
    def hosted_assistant(channel_id: str, controller: ChannelControllerDep, embed: str = ""):
        if embed == "1":
            frame = controller.widget_frame(channel_id)
            if frame:
                canonical, ancestors = frame
                if canonical != channel_id:
                    return RedirectResponse(f"/a/{canonical}?embed=1", headers={"Cache-Control": "no-store"})
                return page(ancestors)
        return page("'none'")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def workspace(path: str):
        # An agent looking for sign-in details under .well-known must not be given a page.
        if path.partition("/")[0] in ("api", "v1", "mcp", ".well-known"):
            raise ServiceError(404, "API endpoint not found.")
        # Files in the build's top folder, such as the logo and the widget script.
        if path and "/" not in path and (dist / path).is_file():
            return FileResponse(dist / path)
        return page("'none'")
