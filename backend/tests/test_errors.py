"""Private vendor diagnostics must never be returned as recovery instructions."""
import logging
from unittest.mock import patch

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from openai import APIStatusError, APITimeoutError

from app.core.errors import register_error_handlers, safe_error_message
from support import ProviderHandler, chat_frames
from test_assistant import AssistantCase
from tests.version_names import named

PRIVATE = "private-provider-sentinel"
REQUEST = httpx.Request("POST", "https://service.invalid/" + PRIVATE)


def rejected(status: int, retry_after: str = "") -> APIStatusError:
    response = httpx.Response(status, request=REQUEST, headers={"retry-after": retry_after})
    return APIStatusError(PRIVATE, response=response, body={"error": PRIVATE})


@pytest.mark.parametrize(("error", "hint"), [
    (rejected(401), "key"),
    (rejected(402), "credits"),
    (rejected(403), "access"),
    (rejected(404), "model"),
    (rejected(429, "17"), "17 seconds"),
    (APITimeoutError(request=REQUEST), "charged"),
    (ValueError(PRIVATE), "try again"),
])
def test_direct_and_nested_failures_return_safe_json(error, hint, caplog):
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/api/v1/example")
    def fail():
        raise RuntimeError(PRIVATE) from error

    with TestClient(app, raise_server_exceptions=False) as client, caplog.at_level(logging.WARNING):
        response = client.get("/api/v1/example")
    assert response.status_code == (500 if isinstance(error, ValueError) else 502)
    assert response.json() == {"detail": safe_error_message(error)}
    assert hint in response.json()["detail"].lower()
    for sentinel in (PRIVATE, type(error).__name__, "RuntimeError", "service.invalid"):
        assert sentinel not in response.text + caplog.text


def test_untrusted_retry_delay_is_not_reflected():
    for delay in ("-1", "99999999999999999", PRIVATE):
        assert delay not in safe_error_message(rejected(429, delay))


class FailureBoundaryTests(AssistantCase):
    def test_bad_origin_gets_a_safe_message_without_the_input(self):
        self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).raise_for_status()
        result = self.client.patch(self.channel_url("widget"), json={"config": {"allowed_origins": ["https://example.org/" + PRIVATE]}})
        assert result.status_code == 422
        assert result.json()["detail"] == "Enter a website origin such as https://example.com."
        assert PRIVATE not in result.text

    def test_invalid_overlap_preserves_settings_and_leaves_the_queue_idle(self):
        path = self.base + "/settings"
        before = self.client.get(path).json()
        response = self.client.patch(path, json={"chunk_overlap": before["chunk_size"]})
        assert response.status_code == 422
        assert "smaller" in response.json()["detail"]
        assert self.client.get(path).json() == before
        self.publish_ingestion.assert_not_called()

    def test_embedding_rejection_is_actionable_and_does_not_end_session(self):
        with patch.object(self.services.ingestion.models, "embed", side_effect=rejected(401)) as embed:
            upload = self.upload().json()
        embed.assert_called_once()
        job = self.services.ingestion_jobs.repository.get(self.org_id, upload["job_id"])
        assert job["status"] == "failed"
        assert "embedding" in job["error"].lower() and "key" in job["error"].lower()
        assert "APIStatusError" not in job["error"] and PRIVATE not in job["error"]
        assert self.client.get("/api/v1/auth/me").status_code == 200
        assert self.client.get(self.base + "/documents").json()[0]["last_error"] == job["error"]

    def test_provider_rejection_preserves_auth_and_hides_private_settings_from_visitors(self):
        self.go_live()
        key = self.create_key()["key"]
        with patch.object(self.services.agent, "chat", side_effect=rejected(401)) as chat:
            body = {"question": "How long?"}
            private = chat_frames(self.client.post(self.base + "/chat", json=body))
            public = chat_frames(self.client.post(self.public() + "/chat", json=body))
            response = self.respond(key)
        assert chat.call_count == 3
        assert private[-1]["type"] == public[-1]["type"] == "run.failed"
        assert "key" in private[-1]["message"].lower()
        assert response.status_code == 502
        for message in (public[-1]["message"], response.json()["detail"]):
            assert "key" not in message.lower() and "Settings" not in message and PRIVATE not in message
        assert self.client.get("/api/v1/auth/me").status_code == 200
        assert self.client.get(self.base + "/sessions").json() == []
        assert self.client.get(self.base + "/visitors").json()["total"] == 0

    def test_rebuilding_draft_and_incompatible_model_stop_before_model_calls(self):
        self.upload()
        self.provider.requests.clear()
        result = self.client.patch(self.base + "/settings", json={"provider": "openai", "api_key": "test-only",
                                                                 "chat_model": "unsupported/vendor-model"})
        assert result.status_code == 422
        assert "model" in result.json()["detail"]
        assert self.client.patch(self.base + "/settings", json={"chunk_size": 500}).is_success
        response = self.client.post(self.base + "/versions", json=named())
        assert response.status_code == 409
        assert "index" in response.json()["detail"].lower()
        assert self.provider.requests == []

    def test_ambiguous_timeout_does_not_replay_the_chat_request(self):
        self.upload()

        def timeout(handler):
            handler.rfile.read(int(handler.headers["Content-Length"]))
            handler.send_response(504)
            handler.end_headers()
            handler.wfile.write(PRIVATE.encode())

        with patch.object(ProviderHandler, "do_POST", autospec=True, side_effect=timeout) as transport:
            response = self.client.post(self.base + "/chat", json={"question": "How long?"})
        terminal = chat_frames(response)[-1]
        assert terminal["type"] == "run.failed"
        assert "charged" in terminal["message"]
        assert PRIVATE not in response.text
        assert self.client.get(self.base + "/sessions").json() == []
        assert transport.call_count == 1

    def test_non_json_model_reply_never_saves_a_turn(self):
        self.upload()
        result = self.client.post(self.base + "/chat", json={"question": "Invalid JSON?"})
        terminal = chat_frames(result)[-1]
        assert terminal["type"] == "run.failed"
        assert "invalid answer" in terminal["message"]
        assert "broken" not in result.text
        assert not self.client.get(self.base + "/sessions").json()
