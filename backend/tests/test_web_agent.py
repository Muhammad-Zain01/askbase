import json
from contextlib import nullcontext
from unittest.mock import patch

import httpx

from app.core.target import Target
from app.services.tool_service import SCRAPERS
from app.tools.practice import ToolTest
from support import AppTestCase, call, chat_frames, chat_result, final
from test_sources import fixture_fetch

FIRST = "https://example.org/report"
SECOND = "https://example.org/article"
NEWS = {"data": [
    {"url": FIRST, "title": "Daily news", "description": "Headline", "published_at": "2026-12-14"},
    {"url": SECOND, "title": "Other report", "description": "Second headline"},
], "key_metadata": {"private": "provider-private"}}


class WebAgentTests(AppTestCase):
    def setUp(self):
        super().setUp()
        for name, adapter in SCRAPERS.items():
            path = self.base + "/settings/integrations/" + name
            with patch.object(adapter, "scrape"):
                assert self.client.post(path, json={"api_key": "test-" + name}).status_code == 204
                assert self.client.post(path + "/test", json={"url": FIRST}).status_code == 204
        self.configure(scraper="contextdev", search_news="contextdev", search_web="contextdev")
        self.enterContext(patch("app.tools.scrapers.fetch", side_effect=fixture_fetch))
        self.enterContext(patch("app.services.website_crawler.fetch", side_effect=fixture_fetch))
        self.news = self.enterContext(patch.object(SCRAPERS["contextdev"], "send", return_value=NEWS))
        self.read = self.enterContext(patch.object(SCRAPERS["contextdev"], "request", side_effect=lambda key, url: {
            "url": url, "markdown": {"success": True, "data": "Full article: " + url},
        }))

    def configure(self, **changes):
        assert self.client.patch(self.base + "/tools", json=changes).status_code == 204

    def ask(self, question, *steps, **options):
        self.provider.scripts[question] = steps
        return self.client.post(self.base + "/chat", json={"question": question, **options})

    def test_no_url_news_then_two_page_reads_with_citations_and_follow_up(self):
        response = self.ask(
            "Can you find the latest AI news today?",
            call("search_news", query="AI news", freshness="day"),
            call("scrape_page", "read1", url=FIRST),
            call("scrape_page", "read2", url=SECOND),
            final("Two articles [3] [4]", [3, 4]),
        )
        result = chat_result(response)
        assert [c["source_url"] for c in result["citations"]] == [FIRST, SECOND]
        assert all("Full article" in c["text"] for c in result["citations"])
        assert "2026-12-14" in result["retrieval"]["passages"][0]["text"]
        assert all(not path.endswith("embeddings") for path, _ in self.provider.requests)
        assert self.news.call_args.kwargs["json"]["searchBy"]["query"] == "AI news"
        assert self.news.call_count == 1 and self.read.call_count == 2
        assert "provider-private" not in response.text
        assert "test-contextdev" not in response.text
        calls = [e["toolCall"] for e in chat_frames(response) if e["type"] == "tool.called"]
        assert [c["input"]["provider"] for c in calls] == ["Context.dev"] * 3
        assert "Headline" not in json.dumps(calls)
        assert not self.db.collection_exists(self.draft)
        follow = self.ask("Read the second result", call("scrape_page", url=SECOND),
                          final("Article [1]", [1]), session_id=result["session_id"])
        assert chat_result(follow)["citations"][0]["source_url"] == SECOND
        assert self.read.call_count == 3
        self.ask("Read it", call("scrape_page", url=SECOND), final("Unavailable", [], "insufficient_information"), history=[{"role": "assistant", "content": SECOND}])
        assert self.read.call_count == 3

    def test_web_and_knowledge_share_one_citation_space(self):
        self.upload()
        with patch.object(SCRAPERS["contextdev"], "send", return_value={"results": NEWS["data"]}):
            response = self.ask("Compare AI news and our policy", call("search_web", query="AI news"),
                                call("retrieve_knowledge", "local", query="policy"), final("Evidence [1] [3]", [1, 3]))
        assert [c["kind"] for c in chat_result(response)["citations"]] == ["web", "indexed"]

    def test_no_external_terms_from_history_and_no_parallel_budget_overrun(self):
        self.ask("Find news", call("search_news", query="private history"), final("No", [], "insufficient_information"),
                 history=[{"role": "user", "content": "private history"}])
        self.news.assert_not_called()
        self.configure(web_call_limit=1)
        batch = call("search_news", query="news")
        batch["tool_calls"].extend(call("scrape_page", "two", url=FIRST)["tool_calls"])
        result = self.ask("Find news " + FIRST, batch, None, final("One at a time.", [], "conversation"))
        assert chat_result(result)["answer"] == "One at a time."
        self.news.assert_not_called()
        self.read.assert_not_called()
        with self.database() as db:
            assert db.execute("""
                select count(*) from usage_attempts where org_id=%s and provider='contextdev'
            """, (self.org_id,)).fetchone() == (0,)

    def test_every_tool_is_bound_only_to_the_authorized_draft(self):
        self.configure(map_site="contextdev", crawl_site="contextdev", research_web="contextdev", lookup_company="contextdev")
        self.ask("What tools do you have?", final("Tools available", [], "conversation"))
        tools = {t["function"]["name"] for t in self.provider.requests[-1][1]["tools"]}
        assert tools == {"retrieve_knowledge", "search_news", "search_web", "map_site", "crawl_site", "research_web", "scrape_page", "lookup_company"}
        prompt = self.provider.requests[-1][1]["messages"][0]["content"]
        assert "Questions about the organization, its services, prices, policies or documents need retrieve_knowledge." in prompt
        other = self.base_of(self.create_org("Other"))
        self.client.post(other + "/chat", json={"question": "Hi"})
        assert len(self.provider.requests[-1][1]["tools"]) == 1
        agent = self.services.agent
        settings = agent.versions.pipeline(self.org_id, Target.draft())
        agent.evaluate(self.org_id, Target.draft(), "Hi", settings, ToolTest())
        assert {t["function"]["name"] for t in self.provider.requests[-1][1]["tools"]} == tools
        self.news.assert_not_called()
        self.read.assert_not_called()

    def test_context_news_domain_limit_is_checked_before_activation(self):
        path = self.base + "/settings/integrations/contextdev"
        origins = ["https://example.org", "https://a.org", "https://b.org", "https://c.org"]
        for enabled in (True, False):
            body = {"origins": origins, "restrict_websites": enabled}
            assert self.client.post(path, json=body).status_code == 204
            with patch.object(SCRAPERS["contextdev"], "scrape"):
                assert self.client.post(path + "/test", json={"url": FIRST}).status_code == 204
            response = self.client.patch(self.base + "/tools", json={"search_news": "contextdev"})
            assert response.status_code == (422 if enabled else 204)
            self.configure(search_web="contextdev")

    def test_three_large_reads_can_all_contribute_evidence(self):
        urls = [FIRST, SECOND, "https://example.org/third"]
        self.read.side_effect = lambda key, url: {
            "url": url, "markdown": {"success": True, "data": "Long text " * 1200},
        }
        response = self.ask("Compare " + " ".join(urls),
                            *(call("scrape_page", str(i), url=url) for i, url in enumerate(urls)),
                            final("Three pages [1] [2] [3]", [1, 2, 3]))
        citations = chat_result(response)["citations"]
        assert [c["source_url"] for c in citations] == urls
        assert all(c["truncated"] for c in citations)
        assert sum(len(c["text"].encode()) for c in citations) < 8000

    def test_map_crawl_and_research_use_distinct_tools_in_draft_chat(self):
        self.configure(map_site="contextdev", crawl_site="contextdev", research_web="contextdev")
        self.news.return_value = {"urls": [{"url": FIRST}, {"url": SECOND}]}
        mapped = self.ask("Map " + FIRST, call("map_site", url=FIRST), final("Pages [1] [2]", [1, 2]))
        assert len(chat_result(mapped)["citations"]) == 2
        self.news.return_value = {"results": [
            {"metadata": {"url": url}, "markdown": "Large article " * 500} for url in (FIRST, SECOND)
        ]}
        crawled = self.ask("Crawl " + FIRST, call("crawl_site", url=FIRST), final("Two pages [1] [2]", [1, 2]))
        assert all(c["truncated"] for c in chat_result(crawled)["citations"])
        self.configure(scraper=None, search_news=None, search_web=None, map_site=None, crawl_site="firecrawl", research_web="firecrawl")
        with patch.object(SCRAPERS["firecrawl"], "send", side_effect=[
            {"id": "job"}, {"status": "completed", "data": {"findings": NEWS["data"]}},
        ]):
            result = self.ask("Research AI news", call("research_web", query="AI news"), final("News [1]", [1]))
            assert chat_result(result)["citations"][0]["source_url"] == FIRST
        self.news.reset_mock()
        batch = call("crawl_site", url=FIRST)
        batch["tool_calls"].extend(call("research_web", "extra", query="news")["tool_calls"])
        with patch.object(SCRAPERS["firecrawl"], "send") as send:
            denied = self.ask("Crawl " + FIRST + " and research news", batch, None, final("One of them.", [], "conversation"))
            assert chat_result(denied)["answer"] == "One of them."
            send.assert_not_called()
            self.news.assert_not_called()

    def test_company_lookup_uses_a_domain_from_the_message_and_counts_once(self):
        self.configure(lookup_company="contextdev", web_call_limit=1)
        profile = {"partial": False, "brand": {"name": "Example Labs", "description": "Makes test tools.", "email": "private@example.org"}}
        body = httpx.Response(200, json={**profile, "key_metadata": {"credits_consumed": 10, "credits_remaining": 5}},
                              request=httpx.Request("POST", "https://api.context.dev/v1/brand"))
        self.news.side_effect = SCRAPERS["contextdev"].__class__.send.__get__(SCRAPERS["contextdev"])
        with patch("app.tools.scrapers.httpx.stream", return_value=nullcontext(body)) as sent:
            answer = self.ask("What does www.example.org do?", call("lookup_company", domain="example.org"), final("Test tools [1]", [1]))
        (source,) = chat_result(answer)["citations"]
        assert (source["source_url"], source["kind"]) == ("https://example.org/", "web")
        assert "Makes test tools." in source["text"] and "private@" not in answer.text
        assert sent.call_count == 1
        with self.database() as db:
            assert db.execute("""
                select operation, quantities->>'credits' from usage_attempts where org_id=%s and provider='contextdev'
            """, (self.org_id,)).fetchall() == [("lookup_company", "10")]
        # A second web call is over the limit of one, so neither is sent.
        batch = call("lookup_company", domain="example.org")
        batch["tool_calls"].extend(call("search_web", "two", query="example")["tool_calls"])
        with patch("app.tools.scrapers.httpx.stream") as sent:
            denied = self.ask("Look up example.org and search example", batch, None, final("One of them.", [], "conversation"))
            assert chat_result(denied)["answer"] == "One of them."
            sent.assert_not_called()

    def test_company_lookup_never_sends_a_domain_the_user_did_not_write(self):
        self.configure(lookup_company="contextdev")
        for question in ("What does Example Labs do?", "Write to ann.lee@example.org", "Compare notexample.org"):
            answer = self.ask(question, call("lookup_company", domain="example.org"), final("Which domain?", [], "conversation"))
            assert chat_result(answer)["answer"] == "Which domain?"
        self.news.assert_not_called()

    def test_settings_replace_prompt_and_callable_tools_on_next_message_in_same_chat(self):
        session = None

        def inspect_turn(**settings):
            nonlocal session
            self.configure(**settings)
            result = self.ask("What can you do?", final("My capabilities", [], "conversation"), session_id=session)
            session = chat_result(result)["session_id"]
            body = self.provider.requests[-1][1]
            prompt = body["messages"][0]["content"]
            names = {t["function"]["name"] for t in body["tools"]}
            assert "retrieve_knowledge" in names
            for name in ("search_news", "search_web", "scrape_page", "crawl_site", "map_site", "research_web", "lookup_company"):
                assert (name in names) == (name in prompt)
            return prompt, names - {"retrieve_knowledge"}

        prompt, names = inspect_turn(search_news=None, search_web=None, scraper="contextdev")
        assert names == {"scrape_page"} and "scrape_page (Context.dev)" in prompt
        assert "Firecrawl" not in prompt and "current events" not in prompt
        prompt, names = inspect_turn(scraper=None, search_news="firecrawl", web_call_limit=2)
        assert names == {"search_news"} and "search_news (Firecrawl)" in prompt
        assert "Context.dev" not in prompt and "at most 2 web calls" in prompt
        prompt, names = inspect_turn(search_news=None)
        assert not names and "Web access is off" in prompt
        self.news.assert_not_called()
        self.read.assert_not_called()

    def test_provider_limits_survive_switches_and_control_crawl_and_prompt(self):
        tools = self.base + "/tools"

        def integration(name):
            return next(i for i in self.client.get(tools).json()["integrations"] if i["id"] == name)

        self.configure(search_web=None, search_news=None, scraper=None, crawl_site="firecrawl",
                       provider="firecrawl", limits={"crawl_pages": 2, "crawl_depth": 2, "firecrawl_credits": 15})
        self.configure(crawl_site="contextdev", provider="contextdev", limits={"crawl_pages": 1})
        assert integration("firecrawl")["saved_capabilities"] == ["crawl_site"]
        assert integration("firecrawl")["limits"]["crawl_pages"] == 2
        assert integration("contextdev")["limits"]["crawl_pages"] == 1
        other = self.base_of(self.create_org("Other limits"))
        assert all(not c["saved_capabilities"] and c["limits"]["crawl_pages"] == 3
                   for c in self.client.get(other + "/tools").json()["integrations"])
        pages = [{"metadata": {"url": url}, "markdown": "Page"} for url in [FIRST, SECOND, FIRST + "/more"]]
        self.news.return_value = {"results": pages}
        answer = self.ask("Crawl " + FIRST, call("crawl_site", url=FIRST), final("Page [1]", [1]))
        assert len(chat_result(answer)["retrieval"]["passages"]) == 1
        assert self.news.call_args.kwargs["json"]["maxPages"] == 1
        self.configure(crawl_site="firecrawl")
        with patch.object(SCRAPERS["firecrawl"], "send", side_effect=[
            {"id": "abc"}, {"status": "completed", "data": pages},
        ]) as send:
            answer = self.ask("Crawl " + FIRST, call("crawl_site", url=FIRST), final("Pages [1] [2]", [1, 2]))
            assert len(chat_result(answer)["retrieval"]["passages"]) == 2
            body = send.call_args_list[0].kwargs["json"]
            assert (body["limit"], body["maxDiscoveryDepth"]) == (2, 2)
            assert "up to 2 pages with a maximum link depth of 2" in self.provider.requests[-1][1]["messages"][0]["content"]
        self.configure(crawl_site=None)
        assert integration("firecrawl")["limits"]["firecrawl_credits"] == 15
        assert self.client.get(tools).json()["crawl_site"] is None

    def test_limits_are_strict_and_name_one_verified_provider(self):
        path = self.base + "/tools"
        for key, value in [("search_results", 6), ("news_results", 0), ("map_links", 11),
                           ("crawl_pages", 4), ("crawl_depth", 0), ("research_sources", True),
                           ("firecrawl_credits", 51), ("crawl_depth", "1"), ("allowExternalLinks", True)]:
            assert self.client.patch(path, json={"limits": {key: value}, "provider": "contextdev", "scraper": None}).status_code == 422
        assert self.client.get(path).json()["scraper"] == "contextdev"
        for body in ({"limits": {"crawl_pages": 2}}, {"provider": "contextdev"}):
            assert self.client.patch(path, json=body).status_code == 422
        assert self.client.patch(path, json={"provider": "missing", "limits": {"crawl_pages": 2}}).status_code == 404
        assert self.client.patch(path, json={"provider": "contextdev", "limits": {"crawl_pages": 2}}).status_code == 204
        saved = {i["id"]: i["limits"]["crawl_pages"] for i in self.client.get(path).json()["integrations"]}
        assert saved == {"firecrawl": 3, "contextdev": 2}
        assert self.client.post(self.base + "/settings/integrations/firecrawl", json={"api_key": "rotated"}).status_code == 204
        assert self.client.patch(path, json={"scraper": None, "search_web": None, "search_news": "firecrawl", "provider": "firecrawl", "limits": {"news_results": 2}}).status_code == 409
        assert self.client.get(path).json()["search_news"] == "contextdev"

    def test_corrected_spelling_and_broader_freshness_are_separate_queries(self):
        self.news.side_effect = [{"data": []}, NEWS]
        result = self.ask("What is anthroupic doing latest news?",
                          call("search_news", query="Anthropic latest news", freshness="day"),
                          call("search_news", "week", query="Anthropic latest news", freshness="week"),
                          final("Latest news [1]", [1]))
        assert chat_result(result)["status"] == "answered"
        assert self.news.call_count == 2

    def test_a_refused_research_request_leaves_the_one_allowed_call(self):
        self.configure(research_web="contextdev")
        question = "Research how PostgreSQL and MySQL differ in replication"
        found = {"status": "ok", "json_content": {"findings": [{"url": FIRST, "title": "Study", "description": "Synthetic finding"}]}, "sources": [FIRST]}
        with patch.object(SCRAPERS["contextdev"], "send", return_value=found) as send:
            response = self.ask(question, call("research_web", query="PostgreSQL MySQL replication contrasts tradeoffs"),
                                call("research_web", "again", query="PostgreSQL MySQL differ replication"), final("Found [1]", [1]))
        assert chat_result(response)["retrieval"]["status"] == "answered"
        assert send.call_count == 1
        # The model is told which of its own words to drop.
        refused = next(m["content"] for path, body in self.provider.requests if path.endswith("chat/completions")
                       for m in body["messages"] if m["role"] == "tool")
        assert "contrasts, tradeoffs" in refused

    def test_recover_from_invalid_page_without_dispatching_it(self):
        result = self.ask("Read " + FIRST, call("scrape_page", url="http://invalid.example"),
                          call("scrape_page", "corrected", url=FIRST), final("Article [1]", [1]))
        assert chat_result(result)["status"] == "answered"
        assert self.read.call_count == 1

    def test_failed_test_does_not_revoke_verified_tools(self):
        path = self.base + "/settings/integrations/contextdev/test"
        assert self.client.post(path, json={"url": "http://invalid.example"}).status_code == 422
        assert self.client.get(self.base + "/tools").json()["search_news"] == "contextdev"
        assert self.client.post(path, json={"capability": "search_news", "url": FIRST}).status_code == 422
        assert self.client.post(path, json={"capability": "search_news", "query": "AI news"}).status_code == 204
        assert self.news.call_count == 1

    def test_capability_checks_for_both_integrations_do_not_change_assignments(self):
        from app.models.tools import WEB_FIELDS
        from app.tools.web_results import WebResult

        before = self.client.get(self.base + "/tools").json()
        for name, adapter in SCRAPERS.items():
            path = self.base + "/settings/integrations/" + name + "/test"
            with patch.object(adapter, "scrape") as scrape, patch.object(
                adapter, "run", return_value=[WebResult(FIRST, "News", "Article")]
            ) as run:
                for operation in WEB_FIELDS:
                    key = "url" if operation in ("scraper", "map_site", "crawl_site") else "query"
                    body = {"capability": operation, key: FIRST if key == "url" else "AI news"}
                    result = self.client.post(path, json=body)
                    assert result.status_code == 204 and not result.content
                assert scrape.call_count == 1
                assert {args.args[1] for args in run.call_args_list} == set(WEB_FIELDS) - {"scraper"}
        after = self.client.get(self.base + "/tools").json()
        assert all(after[op] == before[op] for op in WEB_FIELDS)
