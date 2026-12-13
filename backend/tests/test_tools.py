import sqlite3
from types import SimpleNamespace
from unittest.mock import Mock, patch

from app.services.tool_service import SCRAPERS
from support import PASSWORD, chat_frames, chat_result
from test_assistant import AssistantCase


class ToolTests(AssistantCase):
    def test_connections_are_encrypted_separate_and_opt_in(self):
        fake = SimpleNamespace(name="Example", scrape=Mock())
        with patch.dict(SCRAPERS, {"example": fake}, clear=True):
            path = self.base + "/settings/integrations/example"
            settings = self.base + "/tools"
            other = self.base_of(self.create_org("Other"))
            secret = "connection-test-only"
            body = {"api_key": secret, "origins": ["https://example.org"]}
            assert self.client.post(path, json=body).status_code == 204
            assert secret not in self.client.get(settings).text
            with sqlite3.connect(self.settings.data_dir / "rag.sqlite3") as db:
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
        assert self.client.patch(self.base + "/tools", json={"visitor_activity": True}).status_code == 403
        assert self.client.delete(self.base + "/settings/integrations/example").status_code == 403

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
                assert ("Private query" in workspace.text) != visible


class WebToolTests(AssistantCase):
    def enable(self, name):
        path = f"{self.base}/settings/integrations/{name}"
        body = {"api_key": "test-scraper-only", "origins": ["https://example.com"]}
        assert self.client.post(path, json=body).status_code == 204
        result = self.client.post(path + "/test", json={"url": "https://example.com/"})
        assert result.status_code == 204, result.text
        assert self.client.patch(self.base + "/tools", json={"scraper": name}).status_code == 204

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
            for target in ("live", "r1"):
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
            self.app.state.jobs_controller.ingestion.execute(self.org_id, self.publish_ingestion.call_args.args[2])
            assert self.db.count(self.draft).count == 2
            assert self.client.post(self.base + "/releases").status_code == 201
            assert (
                "Service marker"
                in self.client.post(self.base + "/chat", json={"question": "Find it", "target": "live"}).text
            )
            assert self.client.post(self.base + "/releases/1/live").status_code == 200
            assert (
                "Service marker"
                not in self.client.post(self.base + "/chat", json={"question": "Find it", "target": "live"}).text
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
        tools = self.app.state.tools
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
            self.provider.scripts[question] = [call("scrape_page", url=url), call("scrape_page", "again", url=url)]
            assert chat_result(self.client.post(path, json={"question": question}))["status"] == "no_answer"
            assert request.call_count == 1
            with patch.object(self.app.state.tools.limiter, "limit", 2):
                limited = self.client.post(self.base + "/settings/integrations/firecrawl/test", json={"url": url})
                assert limited.status_code == 429
            assert request.call_count == 1

    def test_concurrent_organizations_keep_connections_and_usage_separate(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        from app.core.errors import ServiceError
        from test_sources import fixture_fetch

        other = self.create_org("Other")
        tools = self.app.state.tools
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
