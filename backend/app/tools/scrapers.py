"""Fixed provider endpoints. Credentials, routes and request bounds stay server-side."""

import json
import re
from time import monotonic, sleep, time
from urllib.parse import urlsplit

import httpx

from app.core.errors import ServiceError
from app.models.tools import WEB_FIELDS
from app.schemas.web import WebLimits
from app.schemas.usage import Operation, Provider, web_usage
from app.services.usage_service import measure
from app.services.website_crawler import (
    MAX_BYTES,
    ScrapedPage,
    WebsiteCrawler,
    fetch,
)
from app.tools.apps.errors import Declined
from app.tools.web_results import (
    approved_url, company_domain, company_profile, crawl_results, public_result_url, results,
)


def check_page(url, origins):
    url = approved_url(url, origins)
    crawler = WebsiteCrawler(url)
    response = fetch(url, lambda candidate: candidate == url and crawler.allowed(candidate))
    if response.url != url or response.status != 200:
        raise ServiceError(422, "Use a direct, publicly readable page URL.")
    return url


def failed(error: Exception, detail: str) -> ServiceError:
    """A service that answers with a 4xx status works, and could not do this one request."""
    refused = isinstance(error, httpx.HTTPStatusError) and error.response.status_code < 500
    return Declined(detail) if refused else ServiceError(502, detail)


class Scraper:
    provider: Provider
    # The web capabilities this provider offers.
    operations: tuple[str, ...] = tuple(field for field in WEB_FIELDS if field != "lookup_company")

    def scrape(self, key: str, url: str, origins: list[str] | None, *, before_request=None) -> ScrapedPage:
        url = check_page(url, origins)
        if before_request:
            before_request()
        try:
            payload = self.request(key, url)
            final, title, markdown = self.extract(payload)
            if not isinstance(final, str) or approved_url(final, origins) != url:
                raise ServiceError(422, "The service did not return the approved URL.")
            if not isinstance(markdown, str) or not markdown.strip():
                raise ServiceError(422, "The service returned no readable text.")
            title = title.strip()[:200] if isinstance(title, str) else ""
            return ScrapedPage(url, title or urlsplit(url).hostname, markdown.strip(), [])
        except (KeyError, TypeError, AttributeError, ValueError, httpx.HTTPError) as exc:
            raise failed(exc, "Could not read the page from the web service.") from exc

    def request(self, key, url):
        return self.send(key, self.endpoint, json=self.payload(url))

    def run(self, key, operation, value, origins, check, freshness=None, *, limits=WebLimits()):
        if operation in ("map_site", "crawl_site"):
            value = check_page(value, origins)
            origins = ["https://" + urlsplit(value).netloc]
        check()
        try:
            return self.execute(key, operation, value, origins, check, freshness, limits)
        except (KeyError, TypeError, AttributeError, ValueError, httpx.HTTPError) as exc:
            raise failed(exc, f"{self.name} could not complete this web request.") from exc

    def send(self, key, endpoint, *, operation: Operation = "scraper", method="POST", timeout=20, **options):
        with measure(self.provider, operation) as dispatch:
            payload = self._send(key, endpoint, method, timeout, dispatch, options)
            if dispatch:
                dispatch.quantities = web_usage(operation, payload)
            return payload

    @staticmethod
    def _send(key, endpoint, method, timeout, dispatch, options):
        deadline = monotonic() + timeout + 5
        with httpx.stream(
            method,
            endpoint,
            headers={"Authorization": f"Bearer {key}"},
            **options,
            timeout=timeout,
            follow_redirects=False,
        ) as response:
            if dispatch:
                dispatch.response(response.status_code)
            if response.status_code in (401, 403):
                raise ServiceError(502, "The service rejected the API key or website.")
            if response.status_code in (402, 429):
                raise ServiceError(502, "The service quota or rate limit was reached.")
            response.raise_for_status()
            if method == "DELETE":
                return None
            data = bytearray()
            for part in response.iter_bytes(chunk_size=65536):
                data.extend(part)
                if len(data) > MAX_BYTES:
                    raise ServiceError(413, "The web service response exceeds 2 MiB.")
                if monotonic() > deadline:
                    raise ServiceError(504, "The web service timed out.")
            return json.loads(data)


class Firecrawl(Scraper):
    provider = "firecrawl"
    name = "Firecrawl"
    endpoint = "https://api.firecrawl.dev/v2/scrape"

    def payload(self, url):
        return {"url": url, "formats": ["markdown"], "onlyMainContent": True}

    def extract(self, payload):
        data = payload["data"]
        meta = data["metadata"]
        if payload["success"] is not True or meta.get("statusCode", 200) != 200:
            raise Declined("Firecrawl could not read that page.")
        return meta["url"], meta.get("title"), data["markdown"]

    def execute(self, key, operation, value, origins, check, freshness, limits):
        base = "https://api.firecrawl.dev/v2"
        if operation in ("search_web", "search_news"):
            source = "news" if operation == "search_news" else "web"
            limit = limits.news_results if source == "news" else limits.search_results
            body = dict(query=value, sources=[{"type": source}], limit=limit)
            if origins is not None:
                body["includeDomains"] = [urlsplit(site).hostname for site in origins]
            if freshness:
                body["tbs"] = {"day": "qdr:d", "week": "qdr:w", "month": "qdr:m"}[freshness]
            payload = self.send(key, base + "/search", operation=operation, json=body)
            return results(payload["data"][source], origins, limit=limit)
        if operation == "map_site":
            payload = self.send(key, base + "/map", operation=operation, json=dict(url=value, limit=limits.map_links, includeSubdomains=False))
            return results(payload["links"], origins, limit=limits.map_links, links=True)
        if operation == "crawl_site":
            payload = self.job(key, operation, base + "/crawl", dict(
                url=value, limit=limits.crawl_pages, maxDiscoveryDepth=limits.crawl_depth, allowExternalLinks=False,
                allowSubdomains=False, ignoreQueryParameters=True, ignoreRobotsTxt=False,
                scrapeOptions={"formats": ["markdown"], "onlyMainContent": True},
            ), check)
            return crawl_results(payload, origins, limits.crawl_pages)
        if operation == "research_web":
            schema = {"type": "object", "properties": {"findings": {"type": "array", "items": {
                "type": "object", "properties": {k: {"type": "string"} for k in ("title", "url", "description")},
                "required": ["title", "url", "description"],
            }}}, "required": ["findings"]}
            body = dict(prompt=f"Return up to {limits.research_sources} findings, each with its exact source URL and supporting "
                        "description. Research: " + value, schema=schema, maxCredits=limits.firecrawl_credits, effort="low")
            if origins is not None:
                body.update(urls=origins, strictConstrainToURLs=True)
            data = self.job(key, operation, base + "/agent", body, check)
            return results(data["findings"], origins, limit=limits.research_sources)
        raise ServiceError(422, "Unknown web tool.")

    def job(self, key, operation, endpoint, body, check):
        job = self.send(key, endpoint, operation=operation, json=body)
        identifier = job["id"]
        if not isinstance(identifier, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", identifier):
            raise ServiceError(502, "Invalid Firecrawl job identifier.")
        # Never follow provider-supplied status or pagination URLs with a bearer token.
        path = f"{endpoint}/{identifier}"
        terminal = False
        deadline = monotonic() + 40
        try:
            while monotonic() < deadline:
                check()
                status = self.send(key, path, operation="poll", method="GET", timeout=8)
                if status["status"] == "completed":
                    terminal = True
                    return status["data"]
                if status["status"] in ("failed", "cancelled"):
                    terminal = True
                    raise ServiceError(502, "Firecrawl could not complete the job. Check your credit limit.")
                sleep(1)
            raise ServiceError(504, "Firecrawl took too long. Try a narrower request.")
        finally:
            if not terminal:
                try:
                    self.send(key, path, operation="cancel", method="DELETE", timeout=3)
                except (ServiceError, httpx.HTTPError):
                    pass


class ContextDev(Scraper):
    provider = "contextdev"
    operations = WEB_FIELDS
    name = "Context.dev"
    endpoint = "https://api.context.dev/v1/web/scrape"

    def payload(self, url):
        return {"url": url, "formats": {"markdown": True}}

    def extract(self, payload):
        markdown = payload["markdown"]
        if markdown["success"] is not True:
            raise Declined("Context.dev could not read that page.")
        return payload["url"], (payload.get("metadata") or {}).get("title"), markdown["data"]

    def execute(self, key, operation, value, origins, check, freshness, limits):
        base = "https://api.context.dev/v1"
        domains = [urlsplit(site).hostname for site in origins or []]
        if operation == "search_web":
            body = dict(query=value, numResults=limits.search_results)
            if domains:
                body["includeDomains"] = domains
            if freshness:
                body["freshness"] = {"day": "last_24_hours", "week": "last_week", "month": "last_month"}[freshness]
            return results(self.send(key, base + "/web/search", operation=operation, json=body)["results"], origins, limit=limits.search_results)
        if operation == "search_news":
            # Topic queries use relevance. Context.dev rejects newest sorting outside company searches.
            body = dict(searchBy={"type": "natural_language", "query": value}, limit=limits.news_results)
            filters = {}
            if domains:
                if len(domains) > 3:
                    raise ServiceError(422, "Context.dev news supports up to three allowed sites. Use web search instead.")
                filters["sourceDomain"] = domains
            if freshness:
                days = {"day": 1, "week": 7, "month": 30}[freshness]
                filters["date"] = {"from": int((time() - days * 86400) * 1000)}
            if filters:
                body["filterBy"] = filters
            try:
                payload = self.send(key, base + "/news/search", operation=operation, json=body)
            except httpx.HTTPStatusError as exc:
                status = exc.response.status_code
                if status in (400, 422):
                    raise Declined(f"Context.dev rejected the news search request (HTTP {status}).") from exc
                raise
            return results(payload["data"], origins, limit=limits.news_results)
        if operation == "map_site":
            params = dict(domain=urlsplit(value).hostname, maxLinks=limits.map_links, includeSubdomains=False)
            data = self.send(key, base + "/web/urls", operation=operation, method="GET", params=params)
            return results(data["urls"], origins, limit=limits.map_links, links=True)
        if operation == "crawl_site":
            body = dict(url=value, maxPages=limits.crawl_pages, maxDepth=limits.crawl_depth, useMainContentOnly=True,
                        urlRegex="^" + re.escape(origins[0]) + "/")
            pages = self.send(key, base + "/web/crawl", operation=operation, json=body, timeout=40)["results"]
            return crawl_results(pages, origins, limits.crawl_pages)
        if operation == "research_web":
            body = dict(task=f"Return up to {limits.research_sources} findings. Give each finding its source URL and supporting "
                        "description. Research: " + value, mode="fast",
                        json_format={"findings": [{"url": "", "title": "", "description": ""}]})
            if domains:
                body["controls"] = {"sources": domains}
            data = self.send(key, base + "/web/answers", operation=operation, json=body, timeout=40)
            sources = {public_result_url(url, origins) for url in data["sources"]}
            return results(data["json_content"]["findings"], origins, limit=limits.research_sources, sources=sources)
        if operation == "lookup_company":
            domain = company_domain(value, origins)
            body = dict(type="by_domain", domain=domain, timeoutOpts=dict(milliseconds=30_000, behavior="return-partial"))
            try:
                data = self.send(key, base + "/brand", operation=operation, json=body, timeout=40)
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == 400:
                    raise Declined("Context.dev found no company for this domain.") from exc
                raise
            return company_profile(data["brand"], domain, data.get("partial") is True)
        raise ServiceError(422, "Unknown web tool.")
