"""Notion and Google Drive through the real agent, API and storage. Only the HTTP calls to the services are faked."""
import base64
import json
from unittest.mock import patch
from urllib.parse import parse_qs

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from fastapi.testclient import TestClient

from app.core.errors import ServiceError
from app.tools import document_sources
from app.tools.document_sources import SOURCES, service_account
from app.tools.documents import MAX_PASSAGES, relevant_passages
from tests import support
from tests.support import AppTestCase, call, chat_frames, chat_result, final
from tests.test_office_files import workbook_file

SIGNER = rsa.generate_private_key(public_exponent=65537, key_size=2048)
GOOGLE_KEY = json.dumps({
    "type": "service_account", "client_email": "reader@demo.iam.gserviceaccount.com",
    "token_uri": "https://attacker.example/token",
    "private_key": SIGNER.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                        serialization.NoEncryption()).decode(),
})
SHEET = "application/vnd.google-apps.spreadsheet"


class FakeServices:
    """Answers like Notion and Google, and remembers every request."""

    def __init__(self):
        self.requests = []
        self.status = 200

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.status != 200:
            return httpx.Response(self.status, json={"message": "private provider text"})
        host, path = request.url.host, request.url.path
        if host == "api.notion.com":
            if path == "/v1/users/me":
                return httpx.Response(200, json={"bot": {"workspace_name": "Acme HQ"}})
            if path == "/v1/search":
                return httpx.Response(200, json={"results": [{
                    "object": "page", "id": "page-1", "url": "https://app.notion.com/page-1",
                    "last_edited_time": "2026-12-01T10:00:00Z",
                    "properties": {"Name": {"type": "title", "title": [{"plain_text": "Leave policy"}]}},
                }, {"object": "page", "id": "../users"}]})
            return httpx.Response(200, json={"markdown": "Staff get 22 days of leave."})
        if host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "short-lived"})
        assert host == "www.googleapis.com" and request.headers["authorization"] == "Bearer short-lived"
        if path.endswith("/export"):
            return httpx.Response(200, content=workbook_file())
        return httpx.Response(200, json={"files": [
            {"id": "sheet-1", "name": "Price list", "mimeType": SHEET, "modifiedTime": "2026-12-02T00:00:00Z",
             "webViewLink": "https://docs.google.com/spreadsheets/d/sheet-1"},
            {"id": "zip-1", "name": "Archive", "mimeType": "application/zip"}]})


def fake_http(services):
    def stream(method, url, follow_redirects, **options):
        assert follow_redirects is False
        return httpx.Client(transport=httpx.MockTransport(services)).stream(method, url, **options)
    return patch.object(document_sources.httpx, "stream", stream)


def test_long_documents_send_the_passages_about_the_topic():
    filler = [f"Section {n}. " + "General office information. " * 30 for n in range(40)]
    filler[31] = "Parental leave lasts 18 weeks. " + "General office information. " * 25
    passages = relevant_passages("\n\n".join(filler), "How long is parental leave?")
    assert len(passages) == MAX_PASSAGES and "18 weeks" in passages[0]
    assert relevant_passages("Short.", "anything") == ["Short."] and relevant_passages("", "x") == []


@pytest.mark.parametrize("key", [
    "word", "{}", "[]", json.dumps({"type": "service_account", "client_email": 5, "private_key": "x"}),
    json.dumps({**json.loads(GOOGLE_KEY), "private_key": "broken"}),
    json.dumps({**json.loads(GOOGLE_KEY), "client_email": "me@example.com"}),
])
def test_wrong_google_keys_are_explained(key):
    with pytest.raises(ServiceError) as error:
        service_account(key)
    assert error.value.status_code == 422


def test_google_assertion_is_signed_and_only_sent_to_google():
    services = FakeServices()
    with fake_http(services):
        assert SOURCES["google_drive"].verify(GOOGLE_KEY) == ("reader@demo.iam.gserviceaccount.com", True)
        SOURCES["google_drive"].search(GOOGLE_KEY, r"Quinn's \ plan")
    assert {r.url.host for r in services.requests} == {"oauth2.googleapis.com", "www.googleapis.com"}
    assertion = parse_qs(services.requests[0].content.decode())["assertion"][0]
    message, signature = assertion.rsplit(".", 1)
    SIGNER.public_key().verify(base64.urlsafe_b64decode(signature + "=="), message.encode(),
                               padding.PKCS1v15(), hashes.SHA256())
    claims = json.loads(base64.urlsafe_b64decode(message.split(".")[1] + "=="))
    assert claims["scope"].endswith("drive.readonly") and claims["exp"] - claims["iat"] <= 3600
    assert r"name contains 'Quinn\'s \\ plan'" in services.requests[-1].url.params["q"]


class DocumentToolTests(AppTestCase):
    def setUp(self):
        super().setUp()
        self.remote = FakeServices()
        self.enterContext(fake_http(self.remote))
        self.tools = self.base + "/document-tools"

    def connect(self, name="notion", key="ntn_secret"):
        return self.client.post(f"{self.tools}/{name}", json={"key": key} if key else {})

    def ask(self, question, *steps, **options):
        if steps:
            self.provider.scripts[question] = steps
        return self.client.post(self.base + "/chat", json={"question": question, **options})

    def offered(self):
        return json.dumps(self.provider.requests[-1][1].get("tools"))

    def test_notion_search_then_read_gives_a_linked_citation(self):
        self.assertEqual(self.connect().json(), {"account": "Acme HQ", "has_documents": True})
        response = self.ask("How much leave?", call("search_notion", query="leave"),
                            call("read_notion", "two", result=1, topic="leave days"), final("22 days [2]", [2]))
        source = chat_result(response)["citations"][0]
        self.assertEqual((source["filename"], source["text"], source["source_url"]),
                         ("Leave policy", "Staff get 22 days of leave.", "https://app.notion.com/page-1"))
        self.assertEqual(self.remote.requests[-1].url.path, "/v1/pages/page-1/markdown")
        sent = json.dumps(self.provider.requests)
        self.assertNotIn("ntn_secret", sent + response.text)
        self.assertNotIn("page-1", sent)

    def test_google_sheet_is_exported_and_read_by_row(self):
        self.assertEqual(self.connect("google_drive", GOOGLE_KEY).status_code, 200)
        answer = chat_result(self.ask("Price of AB-1204?", call("search_drive", query="price"),
                                      call("read_drive", "two", result=1, topic="AB-1204"), final("49 [2]", [2])))
        self.assertIn("Code: AB-1204 | Price: 49", answer["citations"][0]["text"])
        sent = json.dumps(self.provider.requests)
        self.assertNotIn("secret margin", sent)
        self.assertNotIn("Archive", sent)

    def test_only_documents_found_in_this_turn_can_be_opened(self):
        self.upload()
        self.connect()
        before = len(self.remote.requests)
        replies = iter([call("retrieve_knowledge", query="returns"), call("read_notion", "two", result=1, topic="x"),
                        call("read_notion", "three", result=9, topic="x"), final("No", [], "insufficient_information")])
        with patch.object(support, "agent_message", lambda messages, scripts: next(replies)):
            self.assertEqual(chat_result(self.ask("Open it"))["status"], "no_answer")
        self.assertEqual(len(self.remote.requests), before)

    def test_turning_off_hides_the_tool_and_the_saved_key_turns_it_on(self):
        self.connect()
        self.assertEqual(self.client.post(self.tools + "/notion/disable").status_code, 204)
        self.assertEqual(self.client.get(self.tools).json()[0], {
            "id": "notion", "name": "Notion", "connected": True, "enabled": False, "account": "Acme HQ"})
        self.ask("Hello")
        self.assertNotIn("search_notion", self.offered())
        self.assertEqual(self.connect(key=None).status_code, 200)
        self.ask("Hello")
        self.assertIn("search_notion", self.offered())
        self.assertEqual(self.client.delete(self.tools + "/notion").status_code, 204)
        self.assertEqual(self.connect(key=None).status_code, 422)

    def test_a_failed_test_keeps_the_working_connection_and_hides_provider_text(self):
        self.connect()
        before = self.client.get(self.tools).json()
        for status in (401, 403, 404, 429, 500, 302):
            self.remote.status = status
            response = self.connect(key="other")
            self.assertEqual(response.status_code, 502)
            self.assertNotIn("private provider text", response.text)
        self.remote.status = 200
        self.assertEqual(self.client.get(self.tools).json(), before)
        with self.database() as db:
            stored, = db.execute("select encrypted_key from document_connections").fetchone()
        self.assertNotIn("ntn_secret", stored)
        for key in ("has space", "line\nbreak", "   ", "x" * 10_001):
            response = self.connect(key=key)
            self.assertEqual(response.status_code, 422)
        self.assertEqual(self.connect("gmail").status_code, 404)

    def test_revoking_or_replacing_the_key_stops_a_running_turn(self):
        original = support.agent_message
        for change in (lambda: self.client.post(self.tools + "/notion/disable"), self.connect,
                       lambda: self.client.delete(self.tools + "/notion")):
            self.connect()

            def revoke(messages, scripts, change=change):
                change()
                self.remote.requests.clear()
                return original(messages, scripts)

            with patch.object(support, "agent_message", revoke):
                response = self.ask("Find it", call("search_notion", query="leave"))
            self.assertEqual(chat_frames(response)[-1]["type"], "run.failed")
            self.assertEqual(self.remote.requests, [])

    def test_visitors_releases_and_other_organizations_never_get_the_tools(self):
        self.upload()
        self.connect()
        self.assertEqual(self.client.post(f"{self.base}/releases", json={}).status_code, 201)
        for target in ("live", "r1"):
            self.ask("Hello", target=target)
            self.assertNotIn("notion", self.offered())
        self.assertEqual(self.client.patch(f"{self.base}/assistant", json={"published": True}).status_code, 200)
        visitor = self.client.post(f"/api/v1/public/assistants/{self.org_id}/chat", json={"question": "Hello"})
        self.assertEqual(visitor.status_code, 200)
        self.assertNotIn("notion", self.offered())
        other = self.base_of(self.create_org("Other"))
        self.assertFalse(any(item["connected"] for item in self.client.get(other + "/document-tools").json()))
        self.client.post(other + "/chat", json={"question": "Hello"})
        self.assertNotIn("search_notion", self.offered())

    def test_only_admins_manage_connections(self):
        login = {"email": "m@example.org", "password": support.PASSWORD}
        self.assertEqual(self.client.post(self.base + "/members", json=login).status_code, 201)
        foreign = self.base_of(self.create_org("Foreign")) + "/document-tools"
        member = TestClient(self.app)
        member.app_state.update(self.client.app_state)
        self.assertEqual(member.post("/api/v1/auth/login", json=login).status_code, 200)
        for base, status in ((self.tools, 403), (foreign, 404)):
            self.assertEqual(member.get(base).status_code, status)
            self.assertEqual(member.post(base + "/notion", json={"key": "x"}).status_code, status)
            self.assertEqual(member.post(base + "/notion/disable").status_code, status)
            self.assertEqual(member.delete(base + "/notion").status_code, status)
        self.assertEqual(self.remote.requests, [])
