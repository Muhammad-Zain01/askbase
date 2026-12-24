from contextlib import nullcontext
from unittest.mock import Mock, patch

import httpx
import pytest

from app.core.errors import ServiceError
from app.services.tool_service import SCRAPERS
from test_sources import fixture_fetch

SITE = "https://example.org"
URL = SITE + "/guide"
HIT = {"url": URL, "title": "Guide", "description": "Public evidence"}
PAGE = {"markdown": "Page text", "metadata": {"url": URL, "title": "Guide"}}


def test_context_topic_news_uses_date_filter_without_company_sort():
    provider = SCRAPERS["contextdev"]
    with patch("app.tools.scrapers.time", return_value=1800000000), patch.object(
        provider, "send", return_value={"data": [HIT]}
    ) as send:
        hits = provider.run("fixture", "search_news", "AI news", None, Mock(), freshness="day")
    assert hits[0].url == URL
    send.assert_called_once_with("fixture", "https://api.context.dev/v1/news/search", operation="search_news", json={
        "searchBy": {"type": "natural_language", "query": "AI news"},
        "filterBy": {"date": {"from": 1799913600000}},
        "limit": 5,
    })


@pytest.mark.parametrize("status", [400, 422])
def test_context_news_validation_error_is_specific_and_safe(status):
    response = httpx.Response(status, request=httpx.Request("POST", "https://api.context.dev/v1/news/search"),
                              json={"message": "sensitive provider response"})
    with patch("app.tools.scrapers.httpx.stream", return_value=nullcontext(response)):
        with pytest.raises(ServiceError) as error:
            SCRAPERS["contextdev"].run("fixture", "search_news", "AI news", None, Mock())
    assert error.value.detail == f"Context.dev rejected the news search request (HTTP {status})."


@pytest.mark.parametrize("name", ["contextdev", "firecrawl"])
def test_provider_contracts_and_source_filters(name):
    provider = SCRAPERS[name]
    context = name == "contextdev"
    rows = [dict(HIT, url="https://outside.org/"), HIT, HIT, dict(HIT, url=URL + "?secret=1")]
    with (
        patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
        patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
        patch.object(provider, "send") as send,
    ):
        def run(operation, value, *responses, freshness=None):
            send.reset_mock()
            send.side_effect = responses
            hits = provider.run("fixture", operation, value, [SITE], Mock(), freshness)
            assert [hit.url for hit in hits] == [URL]
            return send.call_args_list[0]

        search = run("search_web", "Example", {"results": rows} if context else {"data": {"web": rows}})
        assert search.args[1].endswith("/web/search" if context else "/v2/search")
        assert search.kwargs["json"]["includeDomains"] == ["example.org"]
        news = run("search_news", "Example", {"data": rows} if context else {"data": {"news": rows}}, freshness="day")
        if context:
            assert news.args[1].endswith("/news/search")
            assert news.kwargs["json"]["filterBy"]["sourceDomain"] == ["example.org"]
            assert news.kwargs["json"]["filterBy"]["date"]["from"] > 0
        else:
            assert news.kwargs["json"]["tbs"] == "qdr:d"
            assert news.kwargs["json"]["sources"] == [{"type": "news"}]
        mapping = run("map_site", URL, {"urls": rows} if context else {"links": rows})
        assert mapping.args[1].endswith("/web/urls" if context else "/map")
        crawl = run("crawl_site", URL, *([{"results": [PAGE]}] if context else [
            {"id": "job"}, {"status": "completed", "data": [PAGE]},
        ]))
        assert crawl.kwargs["json"]["maxPages" if context else "limit"] == 3
        if context:
            answer = run("research_web", "Example", {"json_content": {"findings": rows}, "sources": [URL]})
            assert answer.kwargs["json"]["controls"]["sources"] == ["example.org"]
        else:
            answer = run("research_web", "Example", {"id": "job"}, {"status": "completed", "data": {"findings": rows}})
            assert answer.kwargs["json"]["strictConstrainToURLs"]
            assert answer.kwargs["json"]["maxCredits"] == 50
            assert send.call_args.args[1].endswith("/agent/job")


def test_pending_job_is_cancelled_on_revocation_and_never_follows_untrusted_urls():
    adapter = SCRAPERS["firecrawl"]
    with patch.object(adapter, "send", side_effect=[{"id": "job", "url": "https://other.org"}, None]) as send:
        check = Mock(side_effect=[None, ServiceError(409, "Changed")])
        with pytest.raises(ServiceError, match="Changed"):
            adapter.run("fixture", "research_web", "Example", None, check)
        assert send.call_args.kwargs["method"] == "DELETE"
        assert send.call_args.args[1] == "https://api.firecrawl.dev/v2/agent/job"


def test_unrestricted_results_exclude_private_invalid_and_unsourced_evidence():
    adapter = SCRAPERS["contextdev"]
    rows = [dict(HIT, url=value) for value in ("https://127.0.0.1", "https://localhost", "http://example.org")]
    with patch.object(adapter, "send", return_value={"results": rows}):
        assert not adapter.run("fixture", "search_web", "Example", None, Mock())
    with patch.object(adapter, "send", return_value={"json_content": {"findings": [HIT]}, "sources": []}):
        assert not adapter.run("fixture", "research_web", "Example", None, Mock())


@pytest.mark.parametrize("name", ["firecrawl", "contextdev"])
def test_caps_limit_outgoing_requests_and_returned_rows(name):
    from app.schemas.web import WebLimits

    provider = SCRAPERS[name]
    context = name == "contextdev"
    hits = [HIT, dict(HIT, url=SITE + "/second"), dict(HIT, url=SITE + "/third")]
    limits = WebLimits(search_results=1, news_results=2, map_links=1, research_sources=1, firecrawl_credits=20)
    with (
        patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
        patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
        patch.object(provider, "send") as send,
    ):
        def run(operation, count, *responses):
            send.reset_mock()
            send.side_effect = responses
            rows = provider.run("fixture", operation, URL if operation == "map_site" else "Example",
                                [SITE], Mock(), limits=limits)
            assert len(rows) == count
            return send.call_args_list[0].kwargs

        search = run("search_web", 1, {"results": hits} if context else {"data": {"web": hits}})
        assert search["json"]["numResults" if context else "limit"] == 1
        news = run("search_news", 2, {"data": hits} if context else {"data": {"news": hits}})
        assert news["json"]["limit"] == 2
        mapping = run("map_site", 1, {"urls": hits} if context else {"links": hits})
        assert (mapping["params"]["maxLinks"] if context else mapping["json"]["limit"]) == 1
        if context:
            answer = run("research_web", 1, {"json_content": {"findings": hits}, "sources": [h["url"] for h in hits]})
            assert "up to 1" in answer["json"]["task"]
        else:
            answer = run("research_web", 1, {"id": "job"}, {"status": "completed", "data": {"findings": hits}})
            assert answer["json"]["maxCredits"] == 20
            assert "up to 1" in answer["json"]["prompt"]


BRAND = {
    "domain": "example.com", "name": "Example Labs", "description": "Makes test tools.", "slogan": None, "socials": {"x": "https://x.com/example"},
    "links": {"careers": "https://example.com/jobs", "blog": None, "terms": "https://127.0.0.1/terms"},
    "industries": [{"industry": "Technology", "subindustry": "Software"}, "invalid"],
    "employees": {"count": None, "min": 11, "max": 50}, "stock": None,
    "address": {"street_address": "1 Private Road", "city": "Oslo", "region": None, "country": "Norway"},
    "email": "ann@example.com", "phone": "+47 000", "logo": {"light": {"url": "https://media.example.com/logo.svg"}},
}


def lookup(value, reply=None, origins=None, **options):
    adapter = SCRAPERS["contextdev"]
    with patch.object(adapter, "send", return_value=reply or {"partial": False, "brand": BRAND}, **options) as send:
        return adapter.run("fixture", "lookup_company", value, origins, Mock()), send


@pytest.mark.parametrize("value", ["example.com", "EXAMPLE.com", "www.example.com", "https://www.example.com/about?x=1"])
def test_company_lookup_sends_the_domain_and_keeps_only_company_facts(value):
    rows, send = lookup(value)
    send.assert_called_once_with("fixture", "https://api.context.dev/v1/brand", operation="lookup_company", timeout=40, json={
        "type": "by_domain", "domain": "example.com", "timeoutOpts": {"milliseconds": 30_000, "behavior": "return-partial"}})
    (row,) = rows
    assert (row.title, row.url) == ("Example Labs", "https://example.com/")
    assert row.text.splitlines() == [
        "Description: Makes test tools.", "Industry: Technology / Software", "Employees: 11-50", "Headquarters: Oslo, Norway",
        "Links: https://example.com/jobs, https://x.com/example"]


def test_company_lookup_says_when_the_profile_is_incomplete_and_returns_nothing_for_an_empty_one():
    rows, _ = lookup("example.com", {"partial": True, "brand": {"name": "Example", "description": "Tools."}})
    assert rows[0].text.endswith("Some details could not be found in time.")
    assert lookup("example.com", {"partial": True, "brand": {"name": "Example", "links": [], "industries": None}})[0] == []
    for reply in ({"brand": None}, {"brand": []}, {"status": "ok"}):
        with pytest.raises(ServiceError) as error:
            lookup("example.com", reply)
        assert error.value.status_code == 502


@pytest.mark.parametrize("value", ["localhost", "127.0.0.1", "service.internal", "example", "a b.com", "ann@example.com/x y"])
def test_company_lookup_refuses_a_private_or_invalid_domain_before_sending(value):
    with patch.object(SCRAPERS["contextdev"], "send") as send, pytest.raises(ServiceError) as error:
        SCRAPERS["contextdev"].run("fixture", "lookup_company", value, None, Mock())
    assert error.value.status_code == 422
    send.assert_not_called()


def test_company_lookup_follows_the_allowed_websites():
    assert lookup("example.com", origins=["https://www.example.com"])[0]
    with pytest.raises(ServiceError, match="allowed website"):
        lookup("other.org", origins=["https://example.com"])


def test_company_lookup_reports_an_unknown_domain_without_the_provider_text():
    response = httpx.Response(400, request=httpx.Request("POST", "https://api.context.dev/v1/brand"),
                              json={"error_code": "NOT_FOUND", "message": "sensitive provider response"})
    with patch("app.tools.scrapers.httpx.stream", return_value=nullcontext(response)):
        with pytest.raises(ServiceError) as error:
            SCRAPERS["contextdev"].run("fixture", "lookup_company", "example.com", None, Mock())
    assert error.value.detail == "Context.dev found no company for this domain."
    with pytest.raises(ServiceError, match="Unknown web tool"):
        SCRAPERS["firecrawl"].run("fixture", "lookup_company", "example.com", None, Mock())
