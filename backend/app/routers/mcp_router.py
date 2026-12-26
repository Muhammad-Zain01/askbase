from fastapi import APIRouter, Depends
from fastapi.responses import Response

from app.http_providers import AgentsDep, WorkspaceKeyDep, own_site_only

router = APIRouter(tags=["Agents"], include_in_schema=False)


@router.post("/mcp", dependencies=[Depends(own_site_only)])
async def agent_request(access: WorkspaceKeyDep, agents: AgentsDep) -> Response:
    """The one door for a workspace key. The answer is an MCP message, written by the SDK."""
    return agents.answer(access)


@router.get("/mcp")
async def no_stream() -> Response:
    """Agents ask here for a stream of messages. There is none, and the web app must not answer instead."""
    return Response(status_code=405, headers={"Allow": "POST"})
