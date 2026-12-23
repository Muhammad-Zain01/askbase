"""Web search and page reading in a channel answer that a crash cuts off."""
from contextlib import nullcontext
from unittest.mock import patch

import httpx

from app.services.agent_service import CHANGE_UNCONFIRMED
from recovery_fixture import call, dies_after_sending, final
from test_answer_resume import ResumeCase, dies_at_model_call
from test_version_tools import PAGE, ToolVersionCase
from tests.version_names import named

QUESTION = 'Find AI news and add the note "Gate code 1234" to order 42.'
FOUND = [{"url": PAGE, "title": "Report", "description": "AI news"}]


class WebResumeTests(ResumeCase):
    def setUp(self):
        super().setUp()
        self.sends, self.web_status = [], 200
        self.enterContext(patch("app.tools.scrapers.httpx.stream", side_effect=self.web_service))
        # The real one asks DNS and the website's robots.txt.
        self.enterContext(patch("app.tools.scrapers.check_page", side_effect=lambda url, origins: url))
        self.publish_web()
        self.sends.clear()

    def web_service(self, method, url, **_):
        self.sends.append(url.rsplit("/v1/", 1)[-1])
        body = {"results": FOUND, "data": FOUND} if url.endswith("/search") else {
            "url": PAGE, "metadata": {"title": "Report"}, "markdown": {"success": True, "data": "The whole report."}}
        return nullcontext(httpx.Response(self.web_status, request=httpx.Request(method, url), json=body))

    def publish_web(self, limit=3):
        ToolVersionCase.web_tools(self, limit=limit, scraper="contextdev")
        note = next(item for item in self.client.get(self.base + "/tools").json()["connectors"] if item["name"] == "Notes")
        self.client.post(self.base + "/versions", json={**named(), "tools": {
            "knowledge": True, "web": ["search_web", "search_news", "scraper"],
            "operations": [{"connector_id": note["id"], "name": note["tools"][0]["name"]}]}}).raise_for_status()

    def script(self, *replies, question=QUESTION):
        super().script(*replies, question=question)

    def message(self, external_id="E1", question=QUESTION, **options):
        return super().message(external_id, question, **options)

    @staticmethod
    def find(call_id="find", query="AI news"):
        return call("search_web", call_id, query=query)

    @staticmethod
    def open_result():
        return call("scrape_page", "open", url=PAGE)

    def cut_off(self, model_call, *replies):
        self.script(*replies)
        delivery_id = self.message()
        with dies_at_model_call(model_call):
            self.crash(delivery_id)
        return delivery_id

    def tools_offered(self):
        return [{tool["function"]["name"] for tool in body.get("tools") or []}
                for path, body in self.provider.requests if path.endswith("/chat/completions")]

    def test_every_crash_point_of_a_search_and_a_page_it_found(self):
        self.script(self.find(), self.open_result(), final("It is out. [1] [2]", [1, 2]))
        _, unsure = self.every_crash_point(writes=0)
        self.assertEqual(unsure, 0)

    def test_every_crash_point_of_a_search_and_a_change(self):
        self.script(self.find(), self.add_note(), final("Found and added. [1]", [1, 2]))
        points, unsure = self.every_crash_point(writes=1)
        self.assertLessEqual(unsure, 3, points)

    def test_a_page_found_before_the_crash_can_be_opened_after_it(self):
        """Its address is in no message of the person, so only the restored search result allows it."""
        delivery_id = self.cut_off(2, self.find(), self.open_result(), final("It is out. [2]", [2]))
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.sends), (["It is out. [2]"], ["web/search", "web/scrape"]))
        self.assertEqual(self.outcome(delivery_id)["sources"], [("web", "Report", "scrape_page")])

    def test_the_web_limit_counts_the_calls_made_before_the_crash(self):
        self.publish_web(limit=1)
        self.sends.clear()
        delivery_id = self.cut_off(2, self.find("a"), self.find("b", "AI"), final("Out. [1]", [1]))
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.sends), (["Out. [1]"], ["web/search"]))

    def test_a_failed_search_is_not_paid_for_again(self):
        self.web_status = 500
        delivery_id = self.cut_off(2, self.find(), final("The search failed.", [], "conversation"))
        self.web_status = 200
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.sends), (["The search failed."], ["web/search"]))

    def test_an_integration_removed_after_the_crash_is_not_used(self):
        delivery_id = self.cut_off(2, self.find(), final("Out. [1]", [1]))
        self.client.delete(self.base + "/settings/integrations/contextdev").raise_for_status()
        self.script(final("I cannot search the web.", [], "conversation"))
        self.provider.requests.clear()
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.sends), (["I cannot search the web."], ["web/search"]))
        self.assertFalse(self.tools_offered()[0] & {"search_web", "scrape_page"})

    def test_a_change_cut_off_after_a_search_is_uncertain_and_searches_nothing_again(self):
        self.script(self.find(), self.add_note(), final("Added. [1]", [1]))
        delivery_id = self.message()
        with dies_after_sending():
            self.crash(delivery_id)
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.sends, len(self.writes())), ([CHANGE_UNCONFIRMED], ["web/search"], 1))
