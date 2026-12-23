"""Explicit opt-in only. Each test can use paid credits. Never include credentials in errors."""
import os

import pytest

from app.schemas.web import WebLimits
from app.services.tool_service import SCRAPERS


@pytest.mark.parametrize("name,capability", [(name, tool) for name in sorted(SCRAPERS) for tool in SCRAPERS[name].operations])
def test_live_web_contract(name, capability):
    if os.getenv("ASKBASE_TEST_LIVE_WEB") != "1":
        pytest.skip("Live web tests require explicit opt-in")
    key = os.getenv({"firecrawl": "FIRECRAWL_API_KEY", "contextdev": "CONTEXTDEV_API_KEY"}[name])
    if not key:
        pytest.fail(f"Missing {name} test credential", pytrace=False)
    adapter = SCRAPERS[name]
    url = "https://www.python.org/"
    try:
        if capability == "scraper":
            page = adapter.scrape(key, url, None)
            valid = page.url == url and bool(page.markdown.strip())
        else:
            value = {"map_site": url, "crawl_site": url, "lookup_company": "python.org"}.get(
                capability, "Python programming language versions")
            rows = adapter.run(key, capability, value, None, lambda: None,
                               limits=WebLimits(crawl_pages=2, research_sources=2))
            valid = bool(rows) and all(row.url.startswith("https://") for row in rows)
    except Exception as exc:
        pytest.fail(f"{name} {capability} failed ({type(exc).__name__})", pytrace=False)
    assert valid
