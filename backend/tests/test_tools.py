from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import Mock, patch

from app.services.tool_service import SCRAPERS
from support import PASSWORD, chat_frames, chat_result
from test_assistant import AssistantCase
from tests.version_names import named


class ToolTests(AssistantCase):
    def test_connections_are_encrypted_separate_and_opt_in(self):
        fake = SimpleNamespace(name="Example", operations=("scraper",), scrape=Mock())
        with patch.dict(SCRAPERS, {"example": fake}, clear=True):
            path = self.base + "/settings/integrations/example"
            settings = self.base + "/tools"
            other = self.base_of(self.create_org("Other"))
            secret = "connection-test-only"
            body = {"api_key": secret, "origins": ["https://example.org"]}
            assert self.client.post(path, json=body).status_code == 204
            assert secret not in self.client.get(settings).text
            with self.database() as db:
                assert secret not in str(db.execute("select encrypted_key from tool_connections").fetchall())
            assert not self.client.get(other + "/tools").json()["integrations"][0]["connected"]
            assert self.client.patch(settings, json={"scraper": "example"}).status_code == 409
            assert self.client.post(path + "/test", json={"url": "https://example.org"}).status_code == 204
            assert fake.scrape.call_args.args[0] == secret
            assert self.client.get(settings).json()["scraper"] is None
            assert self.client.patch(settings, json={"scraper": "example"}).status_code == 204
            assert self.client.patch(other + "/tools", json={"scraper": "example"}).status_code == 409
            assert self.client.post(path, json={**body, "api_key": "replaced"}).status_code == 204
            assert self.client.get(settings).json()["scraper"] is None
            assert self.client.delete(path).status_code == 204
            assert not self.client.get(settings).json()["integrations"][0]["connected"]
            assert self.client.patch(settings, json={"scraper": "unknown"}).status_code == 404

    def test_website_lists_are_optional_and_scoped_to_each_connection(self):
        other = self.base_of(self.create_org("Other"))

        def catalog(base):
            return {row["id"]: row for row in self.client.get(base + "/tools").json()["integrations"]}

        path = "/settings/integrations/firecrawl"
        for base in (self.base, other):
            assert self.client.post(base + path, json={"api_key": "test-only"}).status_code == 204
            assert not catalog(base)["firecrawl"]["restrict_websites"]
        for invalid in ([], ["http://example.org"], ["https://*.example.org"], ["https://example.org/docs"],
                        ["https://one.org,two.org"], ["https://example.org"] * 21):
            response = self.client.post(self.base + path, json={"restrict_websites": True, "origins": invalid})
            assert response.status_code == 422
        origins = ["https://example.org", "https://docs.example.org"]
        response = self.client.post(self.base + path, json={
            "restrict_websites": True, "origins": ["https://EXAMPLE.org:443/", *origins],
        })
        assert response.status_code == 204
        assert self.client.post(self.base + path, json={"api_key": "rotated"}).status_code == 204
        saved = catalog(self.base)
        assert saved["firecrawl"]["origins"] == origins
        assert saved["firecrawl"]["restrict_websites"]
        assert not saved["contextdev"]["restrict_websites"]
        for enabled in (False, True):
            assert self.client.post(self.base + path, json={"restrict_websites": enabled}).status_code == 204
            connection = catalog(self.base)["firecrawl"]
            assert connection["origins"] == origins and connection["restrict_websites"] == enabled
        assert catalog(other)["firecrawl"]["origins"] == []
        assert not catalog(other)["firecrawl"]["restrict_websites"]

    def test_web_assignments_are_atomic_scoped_and_revoked_individually(self):
        other = self.base_of(self.create_org("Another"))
        path = self.base + "/settings/integrations/"
        settings = self.base + "/tools"
        for name, adapter in SCRAPERS.items():
            with patch.object(adapter, "scrape"):
                assert self.client.post(path + name, json={"api_key": "fixture"}).status_code == 204
                assert self.client.post(path + name + "/test", json={"url": "https://example.org"}).status_code == 204
        changes = {"search_news": "contextdev", "search_web": "contextdev", "scraper": "firecrawl", "web_call_limit": 2}
        assert self.client.patch(settings, json=changes).status_code == 204
        # Moving one capability leaves the others with the provider they have.
        assert self.client.patch(settings, json={"search_web": "firecrawl"}).status_code == 204
        state = self.client.get(settings).json()
        assert [state[key] for key in ("search_web", "search_news", "scraper", "map_site")] == ["firecrawl", "contextdev", "firecrawl", None]
        assert self.client.patch(settings, json={"search_web": "contextdev", "map_site": "firecrawl"}).status_code == 204
        assert self.client.patch(other + "/tools", json=changes).status_code == 409
        assert self.client.get(other + "/tools").json()["search_web"] is None
        assert self.client.patch(settings, json={"web_call_limit": 5}).status_code == 422
        assert self.client.patch(settings, json={"scraper": None, "map_site": "missing"}).status_code == 404
        # Only Context.dev looks companies up.
        assert self.client.patch(settings, json={"lookup_company": "firecrawl"}).status_code == 422
        assert self.client.get(settings).json()["lookup_company"] is None
        assert self.client.delete(path + "contextdev").status_code == 204
        state = self.client.get(settings).json()
        assert state["search_web"] is state["search_news"] is None
        assert state["scraper"] == state["map_site"] == "firecrawl" and state["web_call_limit"] == 2

    def test_two_admins_changing_different_capabilities_keep_both_changes(self):
        path = self.base + "/settings/integrations/"
        for name, adapter in SCRAPERS.items():
            with patch.object(adapter, "scrape"):
                assert self.client.post(path + name, json={"api_key": "fixture"}).status_code == 204
                assert self.client.post(path + name + "/test", json={"url": "https://example.org"}).status_code == 204
        repository = self.api.shared.tools.repository
        changes = [{"search_web": "firecrawl"}, {"scraper": "contextdev"}, {"map_site": "firecrawl"}, {"search_news": "contextdev"}]
        org_id = self.base.rsplit("/", 1)[1]
        with ThreadPoolExecutor(len(changes)) as pool:
            list(pool.map(lambda change: repository.set_policy(org_id, change), changes))
        state = self.client.get(self.base + "/tools").json()
        for change in changes:
            assert change.items() <= state.items()

    def test_only_admins_manage_connections(self):
        assert (
            self.client.post(
                self.base + "/members", json={"email": "member@example.org", "password": PASSWORD}
            ).status_code
            == 201
        )
        assert (
            self.client.post(
                "/api/v1/auth/login", json={"email": "member@example.org", "password": PASSWORD}
            ).status_code
            == 200
        )
        assert self.client.get(self.base + "/tools").status_code == 403
        body = dict(name="knowledge", text="Unauthorized")
        assert self.client.put(self.base + "/tools/instructions", json=body).status_code == 403
        assert self.client.put(self.base + "/tools/connectors/other/instructions",
                               json=dict(body, revision="a" * 32)).status_code == 403
        assert self.client.patch(self.base + "/tools", json={"visitor_activity": True}).status_code == 403
        assert self.client.delete(self.base + "/settings/integrations/example").status_code == 403

    def test_expired_visitor_window_allows_retry_without_persisting_the_denial(self):
        self.go_live()
        limiter = self.api.visitor_limit
        limiter.limit = 1
        path = self.public() + "/chat"
        chat = {"question": "Hello"}
        assert chat_result(self.client.post(path, json=chat))["status"] == "conversation"
        attempts = len(self.provider.requests)
        assert self.client.post(path, json=chat).status_code == 429
        assert len(self.provider.requests) == attempts
        assert self.client.get(self.base + "/visitors").json()["total"] == 1
        key, = limiter.redis.scan_iter(f"askbase:rate:visitor:{self.channel_id('web')}:*")
        assert 0 < limiter.redis.ttl(key) <= 60
        assert limiter.redis.expireat(key, 1)
        assert chat_result(self.client.post(path, json=chat))["status"] == "conversation"
        assert len(self.provider.requests) == attempts + 1
        assert self.client.get(self.base + "/visitors").json()["total"] == 2

    def test_visibility_is_enforced_on_the_wire(self):
        self.go_live()
        key = self.create_key()["key"]
        for sources in (True, False):
            self.client.patch(self.assistant_url, json={"show_sources": sources})
            for visible in (False, True):
                assert (
                    self.client.patch(
                        self.base + "/tools", json={"visitor_activity": visible, "workspace_activity": not visible}
                    ).status_code
                    == 204
                )
                response = self.client.post(self.public() + "/chat", json={"question": "Private query"})
                assert "Private query" not in response.text
                assert any(e["type"] == "tool.called" for e in chat_frames(response)) == visible
                for answer in (chat_result(response), self.respond(key).json()):
                    assert bool(answer.get("activity")) == visible
                    assert bool(answer["citations"]) == sources
                    assert ("[1]" in answer["answer"]) == sources
                workspace = self.client.post(self.base + "/chat", json={"question": "Private query"})
                assert "Private query" not in workspace.text
                assert any(e["type"] == "tool.called" for e in chat_frames(workspace)) != visible


class WebToolTests(AssistantCase):
    def enable(self, name):
        path = f"{self.base}/settings/integrations/{name}"
        body = {"api_key": "test-scraper-only", "origins": ["https://example.com"]}
        assert self.client.post(path, json=body).status_code == 204
        result = self.client.post(path + "/test", json={"url": "https://example.com/"})
        assert result.status_code == 204, result.text
        assert self.client.patch(self.base + "/tools", json={"scraper": name}).status_code == 204

    def test_toggling_websites_for_both_scrapers(self):
        from support import call, final
        from test_sources import fixture_fetch

        for provider in ("firecrawl", "contextdev"):
            path = f"{self.base}/settings/integrations/{provider}"
            url = f"https://{provider}.example.org/guide"
            origins = ["https://example.com", "https://docs.example.org"]
            payload = (
                {"success": True, "data": {"metadata": {"url": url}, "markdown": "Example"}}
                if provider == "firecrawl" else {"url": url, "markdown": {"success": True, "data": "Example"}}
            )
            with (
                patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
                patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
                patch.object(SCRAPERS[provider], "request", return_value=payload) as request,
            ):
                assert self.client.post(path, json={"api_key": "test-only", "origins": origins}).status_code == 204
                assert self.client.post(path + "/test", json={"url": url}).status_code == 422
                request.assert_not_called()
                assert self.client.post(path, json={"restrict_websites": False, "origins": origins}).status_code == 204
                item = next(row for row in self.client.get(self.base + "/tools").json()["integrations"]
                            if row["id"] == provider)
                assert not item["restrict_websites"] and item["origins"] == origins
                for blocked in ("http://example.org", url + "?q=1", url + "#part", "https://example.org/private"):
                    assert self.client.post(path + "/test", json={"url": blocked}).status_code == 422
                request.assert_not_called()
                assert self.client.post(path + "/test", json={"url": url}).status_code == 204
                assert self.client.patch(self.base + "/tools", json={"scraper": provider}).status_code == 204
                question = "Read " + url
                self.provider.scripts[question] = [call("scrape_page", url=url), final("Example [1]", [1])]
                answer = chat_result(self.client.post(self.base + "/chat", json={"question": question}))
                assert answer["citations"][0]["source_url"] == url
                source = self.client.post(
                    self.base + "/sources/websites", json={"websites": [{"url": url, "extractor": provider}]}
                )
                assert source.status_code == 202
                assert request.call_count == 2
                assert self.client.post(path, json={"restrict_websites": True, "origins": origins}).status_code == 204
                assert self.client.get(self.base + "/tools").json()["scraper"] is None
                assert self.client.post(path + "/test", json={"url": url}).status_code == 422
                assert request.call_count == 2

    def test_capabilities_are_visible_without_a_url_or_paid_call(self):
        from support import final
        from test_sources import fixture_fetch

        with (
            patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
            patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
            patch.object(SCRAPERS["contextdev"], "request", return_value={
                "url": "https://example.com/", "markdown": {"success": True, "data": "OK"},
            }) as request,
        ):
            self.enable("contextdev")
            question = "Can you use Context.dev?"
            self.provider.scripts[question] = [final("I can read a page with Context.dev.", [], "conversation")]
            assert chat_result(self.client.post(self.base + "/chat", json={"question": question}))["status"] == "conversation"
            body = self.provider.requests[-1][1]
            assert "For any factual question call retrieve_knowledge" not in body["messages"][0]["content"]
            tools = {t["function"]["name"]: t["function"]["description"] for t in body["tools"]}
            assert "Context.dev" in tools["scrape_page"]
            assert request.call_count == 1  # connection test only

    def test_firecrawl(self):
        self.check_scraper(
            "firecrawl",
            {
                "success": True,
                "data": {
                    "markdown": "Service marker",
                    "metadata": {"title": "Demo", "url": "https://example.com/"},
                },
            },
        )

    def check_scraper(self, provider, payload):
        from support import call, final
        from test_sources import fixture_fetch

        url = "https://example.com/"
        question = "Read " + url
        adapter = SCRAPERS[provider]
        with (
            patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
            patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
            patch.object(adapter, "request", return_value=payload) as request,
        ):
            self.enable(provider)
            assert self.client.get(self.base + "/sources/websites/extractor").json()["id"] == provider
            self.provider.scripts[question] = [call("scrape_page", url=url), final("Service marker [1]", [1])]
            response = self.client.post(self.base + "/chat", json={"question": question})
            answer = chat_result(response)
            assert answer["citations"][0]["kind"] == "web"
            assert "test-scraper-only" not in response.text
            assert request.call_count == 2
            assert not self.db.collection_exists(self.draft)
            request.assert_called_with("test-scraper-only", url)
            self.go_live()
            self.provider.scripts.clear()
            for target in ("latest", "v1"):
                chat_result(self.client.post(self.base + "/chat", json={"question": question, "target": target}))
                assert [t["function"]["name"] for t in self.provider.requests[-1][1]["tools"]] == [
                    "retrieve_knowledge"
                ]
            assert (
                "Service marker" not in self.client.post(self.public() + "/chat", json={"question": question}).text
            )
            assert request.call_count == 2
            for blocked in (
                "https://another.com/",
                "https://example.com/?private=yes",
                "https://example.com/private",
            ):
                response = self.client.post(
                    self.base + "/settings/integrations/" + provider + "/test", json={"url": blocked}
                )
                assert response.status_code == 422
            assert request.call_count == 2
            self.enable(provider)
            source = self.client.post(
                self.base + "/sources/websites", json={"websites": [{"url": url, "extractor": provider}]}
            )
            assert source.status_code == 202, source.text
            self.services.ingestion_jobs.execute(self.org_id, self.publish_ingestion.call_args.args[2])
            assert self.db.count(self.draft).count == 2
            assert self.client.post(self.base + "/versions", json=named()).status_code == 201
            assert (
                "Service marker"
                in self.client.post(self.base + "/chat", json={"question": "Find it", "target": "latest"}).text
            )
            assert (
                "Service marker"
                not in self.client.post(self.base + "/chat", json={"question": "Find it", "target": "v1"}).text
            )

    def test_contextdev(self):
        self.check_scraper(
            "contextdev",
            {
                "url": "https://example.com/",
                "metadata": {"title": "Demo"},
                "markdown": {"requested": True, "success": True, "data": "Service marker"},
            },
        )

    def test_switch_and_service_failure(self):
        import httpx
        from app.core.errors import ServiceError
        from test_sources import fixture_fetch

        url = "https://example.com/"
        tools = self.services.tools
        fire = {"success": True, "data": {"metadata": {"url": url}, "markdown": "one"}}
        context = {"url": url, "markdown": {"success": True, "data": "two"}}

        def reply(payload, code=200):
            return httpx.Response(code, json=payload, request=httpx.Request("POST", url))

        with (
            patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
            patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
            patch("app.tools.scrapers.httpx.stream") as stream,
        ):
            stream.return_value.__enter__.side_effect = [reply(fire), reply(context)]
            self.enable("firecrawl")
            self.enable("contextdev")
            assert stream.call_args_list[0].kwargs["json"] == {
                "url": url,
                "formats": ["markdown"],
                "onlyMainContent": True,
            }
            assert stream.call_args_list[1].kwargs["json"] == {"url": url, "formats": {"markdown": True}}
            for name, good in [("contextdev", context), ("firecrawl", fire)]:
                assert self.client.patch(self.base + "/tools", json={"scraper": name}).status_code == 204
                other = "firecrawl" if name == "contextdev" else "contextdev"
                with self.assertRaises(ServiceError):
                    tools.scrape(self.org_id, other, url)
                bad_url = "https://example.com/unexpected"
                redirect = (
                    dict(good, url=bad_url)
                    if name == "contextdev"
                    else {"success": True, "data": {"metadata": {"url": bad_url}, "markdown": "private"}}
                )
                errors = [reply({}, code) for code in (401, 402, 429)] + [
                    reply(redirect),
                    reply({}),
                    httpx.ReadTimeout("private"),
                    reply({"data": "x" * 2100000}),
                ]
                stream.return_value.__enter__.side_effect = errors
                for failure in errors:
                    before = stream.call_count
                    with self.assertRaises(ServiceError):
                        tools.scrape(self.org_id, name, url)
                    assert stream.call_count == before + 1
                    assert stream.call_args.args == ("POST", SCRAPERS[name].endpoint)
                assert self.client.delete(self.base + "/settings/integrations/" + name).status_code == 204
                with self.assertRaises(ServiceError):
                    tools.scrape(self.org_id, name, url)

    def test_sandboxed_scraper_and_paid_request_budget(self):
        from support import call, final
        from test_sources import fixture_fetch

        url = "https://example.com/"
        question = "Read " + url
        adapter = SCRAPERS["firecrawl"]
        with (
            patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
            patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
            patch.object(
                adapter,
                "request",
                return_value={
                    "success": True,
                    "data": {"metadata": {"url": url}, "markdown": "Read https://example.com/elsewhere"},
                },
            ) as request,
        ):
            self.enable("firecrawl")
            request.reset_mock()
            path = self.base + "/chat"
            blocked = self.client.post(
                self.base + "/sources/websites",
                json={"websites": [{"url": "https://another.com", "extractor": "firecrawl"}]},
            )
            assert blocked.status_code == 422
            self.provider.scripts[question] = [call("scrape_page", url=url + "elsewhere"), final("No", [])]
            self.client.post(path, json={"question": question})
            request.assert_not_called()
            self.provider.scripts[question] = [call("scrape_page", url=url), call("scrape_page", "again", url=url), final("Page [1]", [1])]
            assert chat_result(self.client.post(path, json={"question": question}))["status"] == "answered"
            assert request.call_count == 1
            with patch.object(self.services.tools.limiter, "limit", 2):
                limited = self.client.post(self.base + "/settings/integrations/firecrawl/test", json={"url": url})
                assert limited.status_code == 429
            assert request.call_count == 1

    def test_concurrent_organizations_keep_connections_and_usage_separate(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        from app.core.errors import ServiceError
        from test_sources import fixture_fetch

        other = self.create_org("Other")
        tools = self.services.tools
        url = "https://example.com/"
        rendezvous = Barrier(2)
        with (
            patch("app.tools.scrapers.fetch", side_effect=fixture_fetch),
            patch("app.services.website_crawler.fetch", side_effect=fixture_fetch),
            patch.object(
                SCRAPERS["firecrawl"],
                "request",
                return_value={"success": True, "data": {"metadata": {"url": url}, "markdown": "A"}},
            ) as first,
            patch.object(
                SCRAPERS["contextdev"],
                "request",
                return_value={"url": url, "markdown": {"success": True, "data": "B"}},
            ) as second,
            patch.object(tools.limiter, "limit", 2),
        ):
            for org, name in [(self.org_id, "firecrawl"), (other, "contextdev")]:
                base = self.base_of(org)
                path = f"{base}/settings/integrations/{name}"
                body = {"api_key": "fixture-" + name, "origins": ["https://example.com"]}
                assert self.client.post(path, json=body).status_code == 204
                assert self.client.post(path + "/test", json={"url": url}).status_code == 204
                assert self.client.patch(base + "/tools", json={"scraper": name}).status_code == 204

            def read(org):
                name = tools.repository.policy(org)["scraper"]
                rendezvous.wait(timeout=5)
                return tools.scrape(org, name, url).markdown

            with ThreadPoolExecutor(max_workers=2) as pool:
                assert list(pool.map(read, (self.org_id, other))) == ["A", "B"]
            for name, request in [("firecrawl", first), ("contextdev", second)]:
                assert request.call_count == 2
                assert all(c.args == ("fixture-" + name, url) for c in request.call_args_list)
            with self.assertRaises(ServiceError) as error:
                tools.scrape(other, "contextdev", url)
            assert error.exception.status_code == 429
