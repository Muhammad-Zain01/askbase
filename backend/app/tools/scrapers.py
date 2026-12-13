"""Fixed provider endpoints for approved, public, single-page reads."""

import json
from time import monotonic
from urllib.parse import urlsplit

import httpx

from app.core.errors import ServiceError
from app.services.website_crawler import (
    MAX_BYTES,
    ScrapedPage,
    WebsiteCrawler,
    fetch,
    normalize_url,
)


def approved_url(url: str, origins: list[str]) -> str:
    try:
        normalized = normalize_url(url)
        parts = urlsplit(normalized)
    except ValueError as exc:
        raise ServiceError(422, "Invalid website URL.") from exc
    if parts.scheme != "https" or parts.query or "#" in url or f"https://{parts.netloc}" not in origins:
        raise ServiceError(422, "Choose a public HTTPS page on an allowed website without a query or fragment.")
    return normalized


class Scraper:
    def scrape(self, key: str, url: str, origins: list[str], *, before_request=None) -> ScrapedPage:
        url = approved_url(url, origins)
        crawler = WebsiteCrawler(url)
        # Resolve and pin locally, check robots, and refuse redirects before sending a paid request.
        response = fetch(url, lambda candidate: candidate == url and crawler.allowed(candidate))
        if response.url != url or response.status != 200:
            raise ServiceError(422, "Use a direct, publicly readable page URL.")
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
            raise ServiceError(502, "Could not read the page from the web service.") from exc

    def request(self, key, url):
        deadline = monotonic() + 25
        with httpx.stream(
            "POST",
            self.endpoint,
            headers={"Authorization": f"Bearer {key}"},
            json=self.payload(url),
            timeout=20,
            follow_redirects=False,
        ) as response:
            if response.status_code in (401, 403):
                raise ServiceError(502, "The service rejected the API key or website.")
            if response.status_code in (402, 429):
                raise ServiceError(502, "The service quota or rate limit was reached.")
            response.raise_for_status()
            data = bytearray()
            for part in response.iter_bytes(chunk_size=65536):
                data.extend(part)
                if len(data) > MAX_BYTES:
                    raise ServiceError(413, "The web service response exceeds 2 MiB.")
                if monotonic() > deadline:
                    raise ServiceError(504, "The web service timed out.")
            return json.loads(data)


class Firecrawl(Scraper):
    name = "Firecrawl"
    endpoint = "https://api.firecrawl.dev/v2/scrape"

    def payload(self, url):
        return {"url": url, "formats": ["markdown"], "onlyMainContent": True}

    def extract(self, payload):
        data = payload["data"]
        meta = data["metadata"]
        if payload["success"] is not True or meta.get("statusCode", 200) != 200:
            raise ServiceError(502, "Firecrawl could not read that page.")
        return meta["url"], meta.get("title"), data["markdown"]


class ContextDev(Scraper):
    name = "Context.dev"
    endpoint = "https://api.context.dev/v1/web/scrape"

    def payload(self, url):
        return {"url": url, "formats": {"markdown": True}}

    def extract(self, payload):
        markdown = payload["markdown"]
        if markdown["success"] is not True:
            raise ServiceError(502, "Context.dev could not read that page.")
        return payload["url"], (payload.get("metadata") or {}).get("title"), markdown["data"]
