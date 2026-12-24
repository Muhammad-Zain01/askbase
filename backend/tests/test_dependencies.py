import asyncio
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from threading import Barrier
from unittest.mock import AsyncMock, Mock, patch

import pytest
from fastapi.testclient import TestClient
from starlette.concurrency import run_in_threadpool
from support import AppTestCase

from app.application import create_app
from app.core.config import Settings
from app.core.errors import ServiceError
from app.core.visitor_updates import VisitorUpdates
from app.dependencies import MemberAccess
from app.http_providers import (
    AuthControllerDep,
    MemberControllerDep,
    get_auth_controller,
    get_member_controller,
    get_visitor_updates,
)


class DependencyTests(AppTestCase):
    def test_controllers_are_cached_per_request_and_reuse_application_services(self):
        seen = []

        @self.app.post("/_test/lifetime")
        def lifetime(first: AuthControllerDep, second: AuthControllerDep):
            seen.append(first)
            return first is second

        for _ in range(2):
            self.assertIs(self.client.post("/_test/lifetime").json(), True)
        self.assertIsNot(seen[0], seen[1])
        for controller in seen:
            self.assertIs(controller.service, self.api.auth)

    def test_named_override_applies_to_router_and_nested_authentication(self):
        auth = Mock()
        user = {"id": "fixture", "name": "Fixture", "email": "fixture@example.org"}
        auth.authenticate.return_value = user
        auth.me.return_value = user
        with patch.dict(self.app.dependency_overrides, {get_auth_controller: lambda: auth}):
            self.assertEqual(self.client.get("/api/v1/auth/me").json(), user)
            auth.authenticate.assert_called_once()
            auth.me.assert_called_once_with(user)
        self.assertNotEqual(self.client.get("/api/v1/auth/me").json(), user)

    def test_unexpected_dependency_failure_is_redacted_and_request_local(self):
        auth = Mock()
        auth.authenticate.side_effect = RuntimeError("private-sentinel")
        with patch.dict(self.app.dependency_overrides, {get_auth_controller: lambda: auth}):
            with self.assertLogs("uvicorn.error", level="WARNING") as logs:
                response = self.client.get("/api/v1/auth/me")
            self.assertEqual(response.status_code, 500)
            self.assertIn("category=unexpected", logs.output[0])
            self.assertNotIn("private-sentinel", response.text + str(logs.output))
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 200)

    def test_concurrent_requests_keep_tenant_and_controller_separate(self):
        org_ids = [self.org_id, self.create_org("Other")]
        barrier = Barrier(2)

        @self.app.post("/_test/{org_id}/access")
        def probe(access: MemberAccess, members: MemberControllerDep):
            barrier.wait(timeout=5)
            return {"org_id": access.org_id, "controller": id(members)}

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda org: self.client.post(f"/_test/{org}/access").json(), org_ids))
        self.assertEqual([item["org_id"] for item in responses], org_ids)
        self.assertNotEqual(responses[0]["controller"], responses[1]["controller"])

    def test_visitor_stream_stops_when_membership_is_revoked(self):
        members = Mock()
        members.role_in.side_effect = ["owner", ServiceError(404, "Organization not found.")]

        async def stream(org_id, authorize):
            self.assertEqual(org_id, self.org_id)
            yield "data: changed\n\n"
            await run_in_threadpool(authorize)
            yield "data: unauthorized\n\n"

        updates = Mock(stream=stream)
        with patch.dict(self.app.dependency_overrides, {
            get_visitor_updates: lambda: updates, get_member_controller: lambda: members,
        }):
            response = self.client.get(f"{self.base}/visitors/updates")
        self.assertEqual(response.text, "data: changed\n\n")
        self.assertEqual(members.role_in.call_count, 2)

    def test_independent_applications_keep_their_own_resources(self):
        other = create_app(replace(self.settings, chunk_size=777))
        with TestClient(other) as client:
            self.assertIsNot(client.app_state["services"].shared, self.api.shared)
            self.assertEqual(client.get("/api/v1/auth/setup-options").json()["chunk_size"], 777)
        self.assertEqual(self.client.get("/api/v1/auth/setup-options").json()["chunk_size"],
                         self.settings.chunk_size)


def test_visitor_subscriber_closes_even_if_publisher_cleanup_fails():
    with (patch("app.core.visitor_updates.Redis.from_url") as publisher,
          patch("app.core.visitor_updates.AsyncRedis.from_url") as subscriber):
        updates = VisitorUpdates("redis://localhost")
        publisher.return_value.close.side_effect = RuntimeError("publisher failed")
        subscriber.return_value.aclose = AsyncMock()
        with pytest.raises(RuntimeError, match="publisher failed"):
            asyncio.run(updates.close())
        subscriber.return_value.aclose.assert_awaited_once()


def test_failed_startup_closes_resources_before_serving(tmp_path):
    settings = Settings(database_url="postgresql://localhost/unused", data_dir=tmp_path)
    with (patch("app.composition.application_engine") as engine,
          patch("app.composition.create_celery") as queue,
          patch("app.composition.QdrantClient") as vectors,
          patch("app.composition.RateLimiter") as limiters,
          patch("app.composition.IngestionService", side_effect=RuntimeError("startup failed"))):
        with pytest.raises(RuntimeError, match="startup failed"):
            with TestClient(create_app(settings)):
                pytest.fail("startup must fail")
    engine.return_value.dispose.assert_called_once()
    vectors.return_value.close.assert_called_once()
    queue.return_value.close.assert_called_once()
    # Every limiter that opened before the failure is closed exactly once.
    assert limiters.call_count > 0
    assert limiters.return_value.close.call_count == limiters.call_count


def test_shutdown_drains_chat_and_still_unwinds_after_close_failure(tmp_path):
    settings = Settings(database_url="postgresql://localhost/unused", data_dir=tmp_path)
    order = []
    with (patch("app.composition.application_engine") as engine,
          patch("app.composition.create_celery") as queue,
          patch("app.composition.QdrantClient") as vectors,
          patch("app.composition.VisitorUpdates") as updates,
          patch("app.composition.VisitorPresence") as presence,
          patch("app.composition.ChatPool") as pool):
        pool.return_value.close.side_effect = lambda: order.append("chat")
        presence.return_value.close.side_effect = RuntimeError("cleanup failed")
        updates.return_value.close = AsyncMock(side_effect=lambda: order.append("updates"))
        engine.return_value.dispose.side_effect = lambda: order.append("database")
        with pytest.raises(RuntimeError, match="cleanup failed"):
            with TestClient(create_app(settings)):
                assert not order
    assert order == ["chat", "chat", "updates", "database"]  # the calls pool, then the chat pool
    vectors.return_value.close.assert_called_once()
    queue.return_value.close.assert_called_once()
