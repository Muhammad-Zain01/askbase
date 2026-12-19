"""Run the installed OpenAI client unchanged against an actual loopback AskBase server."""
from threading import Event
from time import monotonic, sleep

import pytest
from openai import APIStatusError, AuthenticationError, BadRequestError, OpenAI, RateLimitError

from native_fixture import NATIVE_MODELS
from test_assistant import AssistantCase
from workspace import serving
from tests.version_names import named

QUESTION = "How long are returns accepted?"
MESSAGES = [{"role": "user", "content": QUESTION}]


class CompatibleTests(AssistantCase):
    def setUp(self):
        super().setUp()
        self.go_live()
        self.key = self.create_key()["key"]
        self.provider.native_requests = []
        self.provider.mode = "ok"
        self.url = self.enterContext(serving(self.settings))
        self.sdk = self.connect("/v1")

    def connect(self, path, key=None):
        return self.enterContext(OpenAI(api_key=key or self.key, base_url=self.url + path, timeout=15))

    def switch(self, provider):
        direct = provider == "openai"
        response = self.client.patch(self.base + "/settings", json={
            "provider": provider, "api_key": provider + "-fixture",
            "chat_model": "openai/gpt-5-mini" if direct else NATIVE_MODELS[provider]})
        assert response.status_code == 200
        assert self.client.post(self.base + "/versions", json=named()).status_code == 201

    def test_sdk_all_providers(self):
        assert [item.id for item in self.sdk.models.list()] == ["askbase"]
        for provider in ("openai", "anthropic", "gemini"):
            self.switch(provider)
            start = len(self.provider.requests) + len(self.provider.native_requests)
            self.exercise(self.sdk)
            assert len(self.provider.requests) + len(self.provider.native_requests) == start + 12
        with self.database() as db:
            assert db.execute("SELECT count(*) FROM visitor_exchanges WHERE org_id=%s AND status='answered'",
                              (self.org_id,)).fetchone() == (12,)
            assert db.execute("SELECT count(*) FROM usage_attempts WHERE org_id=%s AND channel='response_api' "
                              "AND operation='answer'", (self.org_id,)).fetchone() == (24,)

    def exercise(self, sdk, model="askbase"):
        chat = sdk.chat.completions.create(model=model, messages=MESSAGES)
        assert chat.id.startswith("chatcmpl-") and chat.choices[0].finish_reason == "stop"
        assert "30 days" in chat.choices[0].message.content and chat.usage.total_tokens == 120
        assert chat.model_extra["citations"][0]["filename"] == "policy.md"
        with sdk.chat.completions.create(model=model, messages=MESSAGES, stream=True,
                                          metadata={"previous_response_id": chat.id},
                                          stream_options={"include_usage": True}) as stream:
            chunks = list(stream)
        assert chunks[0].choices[0].delta.role == "assistant"
        assert chunks[-2].choices[0].finish_reason == "stop"
        assert not chunks[-1].choices and chunks[-1].usage.total_tokens == 120
        assert "30 days" in "".join(c.choices[0].delta.content or "" for c in chunks[:-1])
        first = sdk.responses.create(model=model, input=QUESTION)
        assert first.status == "completed" and "30 days" in first.output_text
        assert first.usage.input_tokens == 100 and first.usage.output_tokens == 20
        with sdk.responses.stream(model=model, input=[{"role": "user", "content": [
                {"type": "input_text", "text": QUESTION}]}], previous_response_id=first.id) as stream:
            events = list(stream)
            last = stream.get_final_response()
        assert events[0].type == "response.created" and events[-1].type == "response.completed"
        assert last.output_text == first.output_text and last.previous_response_id == first.id
        assert last.usage.total_tokens == 120 and last.id != first.id

    def test_auth_options_tenant_and_rate_limit_before_dispatch(self):
        other = self.create_org("Other")
        self.go_live(other)
        foreign = self.connect("/v1", self.create_key(org_id=other)["key"])
        prior = foreign.responses.create(model="askbase", input="Hello")
        start = len(self.provider.requests)
        with pytest.raises(AuthenticationError):
            self.connect("/v1", "bad-fixture-key").responses.create(model="askbase", input="Hello")
        for args in (dict(model="draft"), dict(tools=[]), dict(temperature=0), dict(input=" "),
                     dict(input=[{"role": "system", "content": "private-sentinel"}]),
                     dict(input=MESSAGES * 2), dict(previous_response_id=prior.id)):
            with pytest.raises(BadRequestError) as failure:
                self.sdk.responses.create(**{"model": "askbase", "input": QUESTION, **args})
            assert failure.value.type == "invalid_request_error" and "sentinel" not in str(failure.value)
        assert len(self.provider.requests) == start
        self.client.patch(self.base + "/assistant", json={"show_sources": False})
        result = self.sdk.responses.create(model="askbase", input=QUESTION)
        assert not result.model_extra.get("citations") and "[1]" not in result.output_text
        for _ in range(self.settings.visitor_rate_limit - 1):
            self.sdk.responses.create(model="askbase", input="Hello")
        with pytest.raises(RateLimitError):
            self.sdk.responses.create(model="askbase", input="Hello")
        assert foreign.responses.create(model="askbase", input="Hello").status == "completed"

    def test_a_key_cannot_continue_a_hosted_web_thread(self):
        hosted = self.connect(self.public_url() + "/openai/v1", "unused")
        parent = hosted.responses.create(model="askbase", input="Hello")
        count = len(self.provider.requests)
        with pytest.raises(BadRequestError):
            self.sdk.responses.create(model="askbase", input="More", previous_response_id=parent.id)
        assert len(self.provider.requests) == count

    def test_workspace_and_hosted_use_their_existing_permissions(self):
        hosted = self.connect(self.public_url() + "/openai/v1", "unused")
        self.exercise(hosted)
        workspace = self.connect(self.base + "/openai/v1", "unused")
        with pytest.raises(AuthenticationError):
            workspace.responses.create(model="draft", input="Hello")
        from app.dependencies import SESSION_COOKIE
        workspace._client.cookies.set(SESSION_COOKIE, self.client.cookies.get(SESSION_COOKIE))
        self.exercise(workspace, "draft")
        for target in ("latest", "v1"):
            assert "30 days" in workspace.responses.create(model=target, input=QUESTION).output_text
        assert len(self.client.get(self.base + "/sessions").json()) == 4
        self.share(False)
        with pytest.raises(APIStatusError) as failure:
            self.sdk.responses.create(model="askbase", input="Hello")
        assert failure.value.status_code == 404

    def test_cancel_native_and_outage_dont_save_or_retry(self):
        self.switch("gemini")
        self.provider.mode = "pause"
        self.provider.entered, self.provider.resume = Event(), Event()
        try:
            with self.sdk.responses.create(model="askbase", input=QUESTION, stream=True) as stream:
                assert next(iter(stream)).type == "response.created"
                assert self.provider.entered.wait(10)
            deadline = monotonic() + 10
            with self.database() as db:
                while db.execute("SELECT count(*) FROM visitor_exchanges WHERE org_id=%s", (self.org_id,)).fetchone()[0]:
                    assert monotonic() < deadline
                    sleep(.05)
        finally:
            self.provider.resume.set()
        self.provider.mode = "timeout"
        with pytest.raises(APIStatusError) as failure:
            self.sdk.responses.create(model="askbase", input=QUESTION)
        assert "private-provider-sentinel" not in str(failure.value)
        assert len(self.provider.native_requests) == 2
        self.provider.mode = "ok"
        assert self.sdk.responses.create(model="askbase", input=QUESTION).status == "completed"

    def test_each_provider_hosted_draft_and_published_with_bound_tools(self):
        from app.dependencies import SESSION_COOKIE
        hosted = self.connect(self.public_url() + "/openai/v1", "unused")
        workspace = self.connect(self.base + "/openai/v1", "unused")
        workspace._client.cookies.set(SESSION_COOKIE, self.client.cookies.get(SESSION_COOKIE))
        for provider in ("openai", "anthropic", "gemini"):
            self.switch(provider)
            self.exercise(hosted)
            self.exercise(workspace, "draft")
            assert self.respond(self.key).json()["citations"]
            if provider != "openai":
                self.provider.mode = "blocked"
                with self.sdk.responses.create(model="askbase", input=QUESTION, stream=True) as stream:
                    failed = list(stream)
                assert failed[-1].type == "response.failed"
                assert not failed[-1].response.output
                self.provider.mode = "ok"
        with self.database() as db:
            for table in ("visitor_exchanges", "messages"):
                assert db.execute(f"SELECT count(*) FROM {table} WHERE org_id=%s", (self.org_id,)).fetchone()[0] == (
                    15 if table == "visitor_exchanges" else 24)

    def test_missing_or_revoked_secrets_and_stale_parent(self):
        from app.dependencies import SESSION_COOKIE
        owner = self.connect(self.base + "/openai/v1", "unused")
        owner._client.cookies.set(SESSION_COOKIE, self.client.cookies.get(SESSION_COOKIE))
        first = owner.responses.create(model="draft", input="Hello")
        owner.responses.create(model="draft", input="Hello", previous_response_id=first.id)
        with pytest.raises(APIStatusError) as conflict:
            owner.responses.create(model="draft", input="Hello", previous_response_id=first.id)
        assert conflict.value.status_code == 409
        key = self.create_key()
        client = self.connect("/v1", key["key"])
        client.responses.create(model="askbase", input="Hello")
        assert self.client.delete(f"{self.channel_url('api')}/keys/" + key["id"]).status_code == 204
        with pytest.raises(AuthenticationError):
            client.chat.completions.create(model="askbase", messages=MESSAGES)
