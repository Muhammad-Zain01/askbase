"""Connecting an organization to Langfuse: who may, what is tested, what is stored and where a key may be sent."""
import socket
import unittest
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.application import create_app
from app.core.config import Settings
from app.core.errors import ServiceError
from app.schemas.observability import exact_origin
from app.tools.outbound import outbound
from tests.langfuse_fixture import PUBLIC, SECRET, langfuse
from tests.support import PASSWORD, AppTestCase


class ObservabilityTests(AppTestCase):
    def setUp(self):
        super().setUp()
        self.server = self.enterContext(langfuse())
        self.services.observability.origins = frozenset({self.server.url})
        self.url = self.base + "/observability"

    def body(self, **changes):
        return {"base_url": self.server.url, "public_key": PUBLIC, "secret_key": SECRET} | changes

    def switches(self, **changes):
        return {"base_url": self.server.url, "public_key": PUBLIC, **changes}

    def connect(self, **changes):
        response = self.client.put(self.url, json=self.body(**changes))
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def stored(self):
        with self.database() as db:
            return db.execute("select org_id, base_url, public_key, encrypted_secret, revision, enabled, include_content,"
                              " project_name from langfuse_connections order by org_id").fetchall()

    def test_saving_tests_the_keys_and_stores_only_ciphertext(self):
        self.assertIsNone(self.client.get(self.url).json())
        saved = self.connect()
        self.assertEqual((saved["project_name"], saved["has_secret"], saved["enabled"], saved["include_content"]),
                         ("Support answers", True, True, False))
        self.assertEqual(self.client.get(self.url).json(), saved)
        (row,), = [self.stored()]
        self.assertNotIn(SECRET, str(row))
        self.assertEqual(self.services.observability.providers.decrypt(row[3]), SECRET)
        for response in (self.client.get(self.url), self.client.post(self.url + "/test", json=self.switches())):
            self.assertNotIn(SECRET, response.text)
            self.assertNotIn(row[3], response.text)

    def test_failed_keys_or_servers_save_nothing_and_say_why(self):
        cases = [
            ((401, {"message": "private-upstream-text"}), 422, "refused these keys"),
            ((403, {}), 422, "refused these keys"),
            ((404, {}), 422, "did not answer like Langfuse"),
            ((200, b"<html>private-upstream-text"), 422, "did not answer like Langfuse"),
            ((200, {"data": []}), 422, "did not answer like Langfuse"),
            ((200, {"data": [{"name": 7}]}), 422, "did not answer like Langfuse"),
            ((200, {"data": [{"name": "leaks " + SECRET}]}), 502, "its own credential"),
            ((500, {"message": "private-upstream-text"}), 502, "problem of its own"),
            ((302, {}, {"Location": "http://127.0.0.1:1/"}), 502, "did not answer at this address"),
        ]
        for answer, status, message in cases:
            with self.subTest(answer=answer):
                self.server.answer = answer
                response = self.client.put(self.url, json=self.body())
                self.assertEqual((response.status_code, message in response.text), (status, True), response.text)
                for private in ("private-upstream-text", SECRET):
                    self.assertNotIn(private, response.text)
        self.assertEqual(self.stored(), [])
        self.server.answer = None
        self.connect()
        before = self.stored()
        self.assertEqual(self.client.put(self.url, json=self.body(secret_key="wrong")).status_code, 422)
        self.assertEqual(self.stored(), before)

    def test_a_stopped_or_silent_server_saves_nothing(self):
        with socket.socket() as closed, socket.socket() as silent:
            closed.bind(("127.0.0.1", 0))
            silent.bind(("127.0.0.1", 0))
            silent.listen()
            for server, message in ((closed, "did not answer at this address"), (silent, "did not answer at this address")):
                url = f"http://127.0.0.1:{server.getsockname()[1]}"
                self.services.observability.origins = frozenset({url})
                with patch("app.services.observability_service.TEST_SECONDS", 0.5):
                    response = self.client.put(self.url, json=self.body(base_url=url))
                self.assertEqual((response.status_code, message in response.text), (502, True), response.text)
        self.assertEqual(self.stored(), [])

    def test_switches_and_disconnect_work_while_langfuse_is_down(self):
        self.connect(include_content=True)
        revision = self.stored()[0][4]
        self.server.answer, self.server.requests = (500, {}), []
        response = self.client.put(self.url, json=self.switches(enabled=True, include_content=False))
        self.assertEqual((response.status_code, response.json()["include_content"]), (200, False), response.text)
        response = self.client.put(self.url, json=self.switches(enabled=False))
        self.assertEqual((response.status_code, response.json()["enabled"]), (200, False))
        self.assertNotEqual(self.stored()[0][4], revision)
        self.assertEqual(self.services.observability.providers.decrypt(self.stored()[0][3]), SECRET)
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertEqual((self.stored(), self.server.requests), ([], []))

    def test_a_saved_secret_never_follows_a_new_address_or_key(self):
        self.connect()
        before, self.server.requests = self.stored(), []
        with langfuse() as other:
            self.services.observability.origins |= {other.url}
            for change in ({"base_url": other.url}, {"public_key": "pk-other"}):
                for response in (self.client.put(self.url, json=self.switches(**change)),
                                 self.client.post(self.url + "/test", json=self.switches(**change))):
                    self.assertEqual((response.status_code, "Enter the secret key" in response.text), (422, True))
            self.assertEqual((other.requests, self.server.requests, self.stored()), ([], [], before))

    def test_only_admins_of_the_organization_reach_it(self):
        self.connect()
        response = self.client.post(f"{self.base}/members", json={"email": "mia@example.com", "password": PASSWORD})
        self.assertEqual(response.status_code, 201, response.text)
        other = self.create_org("Bravo")
        before, self.server.requests = self.stored(), []
        member, stranger = (self.enterContext(TestClient(create_app(self.settings))) for _ in range(2))
        self.assertEqual(member.post("/api/v1/auth/login", json={"email": "mia@example.com", "password": PASSWORD}).status_code, 200)
        elsewhere = self.base_of(other) + "/observability"
        for client, url, status in ((member, self.url, 403), (member, elsewhere, 404), (stranger, self.url, 401)):
            with self.subTest(url=url, status=status):
                self.assertEqual([client.get(url).status_code, client.put(url, json=self.body()).status_code,
                                  client.post(url + "/test", json=self.body()).status_code, client.delete(url).status_code],
                                 [status] * 4)
        # The owner of both organizations sees each one's own connection only.
        self.assertIsNone(self.client.get(elsewhere).json())
        self.assertEqual(self.client.post(elsewhere + "/test", json=self.switches()).status_code, 422)
        self.assertEqual(self.client.delete(elsewhere).status_code, 204)
        self.assertEqual((self.stored(), self.server.requests), (before, []))

    def test_no_key_is_sent_to_an_address_that_is_not_allowed(self):
        self.services.observability.origins = frozenset()
        # A Custom API's approved services are a separate list.
        with patch.dict("os.environ", ASKBASE_LOCAL_SERVICES=self.server.url):
            self.assertEqual(self.client.put(self.url, json=self.body()).status_code, 422)
        for url in ("https://127.0.0.1", "https://localhost", "https://10.0.0.5", "https://169.254.169.254", "https://[::1]",
                    "http://example.com", "https://example.com:8443"):
            with self.subTest(url=url):
                response = self.client.put(self.url, json=self.body(base_url=url))
                self.assertEqual((response.status_code, "ASKBASE_LANGFUSE_ORIGINS" in response.text), (422, True), response.text)
        for url in ("https://example.com/path", "https://user:pw@example.com", "https://example.com?x=1", "ftp://example.com",
                    "example.com", "https://"):
            with self.subTest(url=url):
                response = self.client.put(self.url, json=self.body(base_url=url))
                self.assertEqual((response.status_code, "base URL only" in response.text), (422, True), response.text)
        self.assertEqual((self.server.requests, self.stored()), ([], []))

    def test_testing_saves_nothing(self):
        response = self.client.post(self.url + "/test", json=self.body())
        self.assertEqual((response.status_code, response.json()), (200, {"project_name": "Support answers"}))
        self.assertEqual(self.stored(), [])


def test_origins_have_one_spelling():
    assert exact_origin(" HTTPS://Cloud.Langfuse.com:443/ ") == "https://cloud.langfuse.com"
    assert exact_origin("http://langfuse:3000") == "http://langfuse:3000"
    assert exact_origin("http://[::1]:3000") == "http://[::1]:3000"
    for value in ("http://host:port", "https://a b.com", "https://a.com/#x", "https://a.com\\b"):
        with pytest.raises(ValueError):
            exact_origin(value)


def test_the_operator_lists_exact_origins(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/x")
    monkeypatch.setenv("ASKBASE_LANGFUSE_ORIGINS", "http://Langfuse:3000/, https://traces.internal")
    assert Settings.from_env().langfuse_origins == {"http://langfuse:3000", "https://traces.internal"}
    monkeypatch.setenv("ASKBASE_LANGFUSE_ORIGINS", "langfuse:3000")
    with pytest.raises(ValueError, match="ASKBASE_LANGFUSE_ORIGINS"):
        Settings.from_env()


def test_custom_apis_keep_their_own_address_rule(monkeypatch):
    import asyncio
    monkeypatch.delenv("ASKBASE_LOCAL_SERVICES", raising=False)

    async def send(url):
        async with outbound(url, None, lambda: None) as client, client:
            await client.get(url)

    for url in ("https://127.0.0.1/x", "http://localhost:3000/x"):
        with pytest.raises(ServiceError):
            asyncio.run(send(url))


if __name__ == "__main__":
    unittest.main()
