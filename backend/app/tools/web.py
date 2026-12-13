import asyncio
import re
from time import perf_counter

from langchain_core.tools import tool
from pydantic import BaseModel, ConfigDict, Field

from app.core.errors import ServiceError
from app.repositories.base import utc_now
from app.schemas.rag import Citation
from app.tools.knowledge import Turn
from app.tools.scrapers import approved_url


class Page(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str = Field(min_length=1, max_length=1000)


def page_tool(turn: Turn, service, provider: str, question: str):
    # A page named only in history, retrieved evidence or a model suggestion cannot trigger a request.
    _, origins = service.repository.credentials(turn.org_id, provider)
    allowed = set()
    for candidate in re.findall(r'https://[^\s<>"\x27]+', question):
        try:
            allowed.add(approved_url(candidate.rstrip(".,!)]"), origins))
        except ServiceError:
            continue
    if not allowed:
        return None

    @tool(args_schema=Page)
    async def scrape_page(url: str) -> str:
        """Read one approved HTTPS URL explicitly requested in this message. Cite returned evidence IDs."""
        if approved_url(url, origins) not in allowed:
            raise ServiceError(422, "Only URLs in the question can be read.")
        number = turn.reserve("scrape_page", "single")
        started = perf_counter()
        page = await asyncio.to_thread(service.scrape, turn.org_id, provider, url, turn.events)
        turn.trace.latency_ms += round((perf_counter() - started) * 1000, 1)
        excerpt = page.markdown.encode()[: min(6000, max(0, turn.remaining - 500))].decode(errors="ignore")
        if not excerpt:
            return "[]"
        hit = Citation(
            id=1,
            point_id="web:" + page.url,
            source_url=page.url,
            source_title=page.title,
            filename=page.title,
            page=None,
            chunk=1,
            text=excerpt,
            chunk_size=len(excerpt),
            chunk_overlap=0,
            score=None,
            kind="web",
            fetched_at=utc_now(),
            truncated=len(excerpt) < len(page.markdown),
        )
        return turn.supply([hit], number)

    return scrape_page
