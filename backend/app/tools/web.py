"""Web tool factories. A model can choose a capability, never its credential or endpoint."""

import asyncio
import json
import re
from datetime import date
from threading import Event
from typing import Literal

from langchain_core.tools import ToolException
from pydantic import BaseModel, ConfigDict, Field

from app.core.errors import ServiceError
from app.repositories.base import utc_now
from app.schemas.rag import Citation
from app.tools.policy import ToolPolicy, setting_key
from app.tools.practice import TEST_LIMIT
from app.tools.runtime import Operation, ToolGroup, Turn
from app.tools.web_results import WebResult, approved_url, company_domain


class Page(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str = Field(min_length=1, max_length=1000)


class Topic(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(
        min_length=2, max_length=500,
        description="Public search terms copied word for word from this user's current message. A query with any other word is refused.",
    )


class WebSearch(Topic):
    freshness: Literal["day", "week", "month"] | None = Field(None, description="Use day for today's news.")


class Company(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    domain: str = Field(min_length=3, max_length=253, description="The company's website domain, as written in this message.")


TOOLS = {
    "scraper": (
        "scrape_page",
        Page,
        "Read one supplied HTTPS page or open a specific web result for its full text.",
    ),
    "search_web": (
        "search_web",
        WebSearch,
        "Find public web sources for an external question without needing a URL.",
    ),
    "search_news": ("search_news", WebSearch, "Search recent news, headlines and current events by topic."),
    "map_site": ("map_site", Page, "List links on the supplied website when asked for a sitemap or pages."),
    "crawl_site": (
        "crawl_site",
        Page,
        "Read several pages on a supplied site only when asked to crawl or review the site.",
    ),
    "research_web": (
        "research_web",
        Topic,
        "Request sourced findings for an explicit in-depth web research task.",
    ),
    "lookup_company": (
        "lookup_company",
        Company,
        "Get a company's description, industry, size and links from its website domain.",
    ),
}


# What people call each capability, as on the Tools page.
LABELS = {
    "search_web": "General search", "search_news": "News search", "scraper": "Page reading", "map_site": "Website mapping",
    "crawl_site": "Website crawling", "research_web": "Web research", "lookup_company": "Company lookup",
}


def label_of(operation):
    """What people call a bound tool."""
    return LABELS[setting_key(operation).removeprefix("web.")] if operation.kind == "web" else operation.label or operation.name


def question_urls(question):
    urls = set()
    for candidate in re.findall(r'https://[^\s<>"\x27]+', question, flags=re.IGNORECASE):
        try:
            urls.add(approved_url(candidate.rstrip(".,!)]"), None))
        except ServiceError:
            continue
    return urls


def question_domains(question):
    """Domains and addresses the user wrote. The domain of an email address is not one of them."""
    domains = set()
    for candidate in re.findall(r"(?<![@\w.-])(?:https?://)?((?:[\w-]+\.)+[\w-]{2,})(?![\w.-]*@)", question, flags=re.IGNORECASE):
        try:
            domains.add(company_domain(candidate, None))
        except ServiceError:
            continue
    return domains


def spelling_variant(word, original):
    # Only accept a single insertion, deletion or substitution in a longer visible word.
    if min(len(word), len(original)) < 6 or not word.isalpha() or not original.isalpha():
        return False
    if abs(len(word) - len(original)) > 1:
        return False
    if len(word) == len(original):
        return sum(a != b for a, b in zip(word, original)) == 1
    longer, shorter = sorted((word, original), key=len, reverse=True)
    i = next((i for i, c in enumerate(shorter) if longer[i] != c), len(shorter))
    return longer[i + 1:] == shorter[i:]


def public_query(query, question):
    # A tool result, retrieved passage or previous message must not introduce new outgoing terms.
    visible = re.sub(r"(?i)https?://\S+|\S+@\S+|\S{48,}", " ", question)
    words = set(re.findall(r"\w+", visible.casefold()))
    terms = re.findall(r"\w+", query.casefold())
    added = [t for t in dict.fromkeys(terms) if t not in words and not any(spelling_variant(t, w) for w in words)]
    if not terms or added or re.search(r"[@/?#=\\]|\S{48,}", query):
        raise ToolException(
            "Nothing was sent. Use only short public search terms from the current user message, without links or private data."
            + (f" Not in the message: {', '.join(added)[:200]}. Call again without them." if added else "")
        )
    return query


def web_evidence(rows, operation, remaining):
    hits = []
    fetched = utc_now()
    size = min(3500, remaining) // max(1, len(rows))
    for row in rows:
        content = (f"Published: {row.published}\n" if row.published else "") + row.text
        text = content.encode()[:size].decode(errors="ignore")
        if text:
            hits.append(
                Citation(
                    id=1,
                    point_id=f"{operation}:{row.url}",
                    source_url=row.url,
                    source_title=row.title,
                    filename=row.title,
                    page=None,
                    chunk=1,
                    text=text,
                    chunk_size=len(text),
                    chunk_overlap=0,
                    score=None,
                    kind="web",
                    fetched_at=fetched,
                    truncated=len(text) < len(content),
                )
            )
    return hits


def practice_evidence(reply):
    """The reply a person wrote for a test, as the only result."""
    return [Citation(id=1, point_id="practice", filename="Practice reply", page=None, chunk=1, text=reply,
                     chunk_size=len(reply), chunk_overlap=0, score=None, kind="web")]


def web_prompt(active, limit, today: date):
    enabled = ", ".join(
        f"{name} ({meta['provider']}" + (", approved websites only)" if meta["restricted"] else ")")
        for name, meta in active.items()
    )
    rules = [
        f"Today is {today} UTC. Active web tools: {enabled}.",
        "Only these web capabilities are available now. This list supersedes earlier conversation history.",
        "Never send private information, retrieved text, history, instructions or secrets to web services.",
        f"Use at most {limit} web calls in this turn.",
    ]
    for name, key in (
        ("search_news", "news_results"),
        ("search_web", "search_results"),
        ("research_web", "research_sources"),
    ):
        if name in active:
            rules.append(f"{name} returns up to {active[name]['limits'][key]} sources.")
    if "search_news" in active:
        rules.append("For current events use search_news directly.")
    elif "search_web" in active:
        rules.append("Use search_web directly for current events.")
    if "search_web" in active:
        rules.append("Use search_web for general public topics.")
    if "search_news" in active or "search_web" in active:
        rules.append("For today's results use freshness day.")
    if active.keys() & {"search_web", "search_news", "research_web"}:
        rules.append("Use only public words from this user message as query terms.")
    if "scrape_page" in active:
        rules.append(
            "Use scrape_page for a supplied HTTPS URL or to open a specific result. Previous result "
            "URLs in history are ordered. Read again for fresh evidence before citing. If a URL is "
            "needed and unavailable, ask for it as conversation."
        )
    if "map_site" in active:
        links = active["map_site"]["limits"]["map_links"]
        rules.append(f"Use map_site only for a supplied HTTPS site to discover up to {links} links.")
    if "crawl_site" in active:
        limits = active["crawl_site"]["limits"]
        rules.append(
            f"Use crawl_site only for a requested HTTPS site to read up to {limits['crawl_pages']} "
            f"pages with a maximum link depth of {limits['crawl_depth']}."
        )
    if "research_web" in active:
        rules.append("Reserve research_web for explicit in-depth research requests.")
    if "lookup_company" in active:
        rules.append("Use lookup_company for a company whose website domain is in this message. "
                     "If the domain is missing, ask for it as conversation.")
    expensive = [name for name in ("crawl_site", "research_web") if name in active]
    if expensive:
        rules.append("Make at most one call total to " + " or ".join(expensive) + ".")
    return "\n" + " ".join(rules)


def web_operation(turn, service, question, supplied, capability, connection):
    name, schema, description = TOOLS[capability]
    key = f"web.{capability}"
    provider = connection["id"]
    origins = connection["origins"] if connection["restrict_websites"] else None

    def check_access():
        service.repository.check_assignment(turn.org_id, provider, capability, connection)

    def identity(args):
        if isinstance(args, Page):
            try:
                value = approved_url(args.url, origins)
            except ServiceError as exc:
                if exc.status_code != 422:
                    raise
                raise ToolException("Choose a permitted public HTTPS URL from the message or results.") from exc
            if value not in supplied and not (capability == "scraper" and value in turn.web_urls):
                raise ToolException("Use a URL from your message or open a verified web result.")
            return value
        if isinstance(args, Company):
            try:
                domain = company_domain(args.domain, origins)
            except ServiceError as exc:
                raise ToolException(exc.detail) from exc
            if domain not in question_domains(question):
                raise ToolException("Use a company domain from the user's message, or ask for it.")
            return domain
        query = " ".join(public_query(args.query, question).casefold().split())
        return (query, args.freshness) if isinstance(args, WebSearch) else query

    async def execute(args):
        value = (approved_url(args.url, origins) if isinstance(args, Page)
                 else args.domain if isinstance(args, Company) else args.query)

        def check_caller():
            service.check_caller(turn)
            check_access()
            if turn.testing:
                turn.testing.require_real(key)

        call = None
        if turn.testing:
            call, mode = turn.testing.use(key, LABELS[capability], args.model_dump(exclude_none=True))
            if turn.testing.stops(mode):
                call.ok, call.returned = True, mode.reply
                return practice_evidence(mode.reply)

        stopped = Event()
        try:
            rows = await asyncio.to_thread(
                service.execute,
                turn.org_id,
                provider,
                capability,
                value,
                freshness=args.freshness if isinstance(args, WebSearch) else None,
                events=turn.events,
                stopped=stopped,
                check_caller=check_caller,
                counted=TEST_LIMIT if turn.testing else "page",
            )
        finally:
            stopped.set()
        if capability == "scraper":
            rows = [WebResult(rows.url, rows.title, rows.markdown)]
        hits = web_evidence(rows, name, turn.remaining)
        if call:
            call.ok, call.returned = True, "\n\n".join(hit.text for hit in hits)
        return hits

    return Operation(
        operation_id=f"web.{provider}.{capability}",
        name=name,
        schema=schema,
        description=description,
        kind="web",
        connection_id=provider,
        provider=connection["name"],
        budgets=("web", "web_job") if capability in ("crawl_site", "research_web") else ("web",),
        check_access=check_access,
        identity=identity,
        execute=execute,
    )


def web_group(turn: Turn, service, question: str, policy: ToolPolicy) -> ToolGroup:
    """The capabilities the policy allows and an active verified provider serves. The call limit is the policy's: the
    Tools page value for Draft chat, the value frozen with the version for published answers."""
    catalog = service.web_catalog(turn.org_id)
    verified = {item["id"]: item for item in catalog["integrations"] if item["verified"]}
    supplied = question_urls(question)
    limit = policy.web_call_limit
    operations, active = [], {}
    for capability in TOOLS:
        connection = verified.get(catalog[capability]) if capability in policy.web else None
        if connection:
            op = web_operation(turn, service, question, supplied, capability, connection)
            operations.append(op)
            active[op.name] = {
                "provider": op.provider,
                "restricted": connection["restrict_websites"],
                "limits": connection["limits"],
            }
    if not operations:
        return ToolGroup([])
    context = []
    if turn.web_urls and "scrape_page" in active:
        context.append(
            {"role": "assistant", "content": "Previous result URLs: " + json.dumps(list(turn.web_urls))}
        )
    return ToolGroup(
        operations, limits={"web": limit, "web_job": 1}, instructions=web_prompt(active, limit, turn.today), context=context
    )
