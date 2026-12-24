from datetime import UTC, datetime
from threading import Event, Thread
from unittest.mock import Mock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.application import create_app
from app.core.config import Settings
from app.core.errors import ServiceError
from app.http_providers import get_auth_controller, get_member_controller, get_releases
from app.schemas.release import Release
from app.services.release_service import DAY, RETRY, ReleaseService, latest_release


def release(version="0.3.0"):
    return Release(version=version, published_at=datetime(2026, 12, 22, tzinfo=UTC), notes="Notes", url="https://example.org")


@pytest.mark.parametrize("current, latest, offered", [
    ("0.2.1", "0.2.2", True), ("0.9.0", "0.10.0", True), ("0.2.1", "0.2.1", False), ("0.3.0", "0.2.9", False),
])
def test_offers_only_a_newer_version(current, latest, offered):
    status = ReleaseService(True, current, lambda: release(latest)).status()
    assert status.current == current
    assert (status.update is not None) is offered


def test_asks_once_a_day_and_never_when_off():
    now = [0.0]
    fetch = Mock(return_value=release())
    service = ReleaseService(True, "0.2.1", fetch, lambda: now[0])
    service.status()
    now[0] = DAY - 1
    service.status()
    assert fetch.call_count == 1
    now[0] = DAY
    service.status()
    assert fetch.call_count == 2

    unused = Mock()
    assert ReleaseService(False, "0.2.1", unused).status().update is None
    unused.assert_not_called()


@pytest.mark.parametrize("error", [httpx.ConnectError("offline"), ValueError("not JSON"), KeyError("tag_name")])
def test_a_failed_check_keeps_the_last_answer_and_waits_an_hour(error):
    now = [0.0]
    fetch = Mock(side_effect=[release(), error, release("0.4.0")])
    service = ReleaseService(True, "0.2.1", fetch, lambda: now[0])
    service.status()
    now[0] = DAY
    assert service.status().update.version == "0.3.0"
    now[0] = DAY + RETRY - 1
    service.status()
    assert fetch.call_count == 2
    now[0] = DAY + RETRY
    assert service.status().update.version == "0.4.0"


def test_a_slow_check_does_not_hold_up_other_requests():
    started, finish = Event(), Event()

    def fetch():
        started.set()
        finish.wait(5)
        return release()

    service = ReleaseService(True, "0.2.1", fetch)
    first = Thread(target=service.status)
    first.start()
    assert started.wait(5)
    assert service.status().update is None
    finish.set()
    first.join(5)
    assert service.status().update.version == "0.3.0"


def reply(**changes):
    body = {"tag_name": "v0.3.0", "published_at": "2026-12-22T14:46:19Z", "html_url": "https://elsewhere.example",
            "body": "New things.\r\n\r\n## Docker image (Linux AMD64)\r\n\r\n`digest`", **changes}
    return httpx.Response(200, json=body, request=httpx.Request("GET", "https://api.github.com"))


def test_reads_the_release_without_describing_the_installation():
    with patch("app.services.release_service.httpx.get", return_value=reply()) as get:
        found = latest_release()
    assert (found.version, found.notes) == ("0.3.0", "New things.")
    assert found.url == "https://github.com/Muhammad-Zain01/askbase/releases/tag/v0.3.0"
    assert get.call_args.kwargs["headers"]["User-Agent"] == "AskBase"
    with patch("app.services.release_service.httpx.get", return_value=reply(tag_name="v0.3.0-rc1")):
        with pytest.raises(ValueError):
            latest_release()


@pytest.mark.parametrize("role, status", [("owner", 200), ("admin", 200), ("member", 403), (None, 404)])
def test_only_administrators_of_the_organization_read_it(tmp_path, role, status):
    app = create_app(Settings(database_url="postgresql://localhost/unused", data_dir=tmp_path))
    auth, members = Mock(), Mock()
    auth.authenticate.return_value = {"id": "u"}
    members.role_in.side_effect = [role] if role else ServiceError(404, "Organization not found.")
    app.dependency_overrides = {
        get_auth_controller: lambda: auth, get_member_controller: lambda: members,
        get_releases: lambda: ReleaseService(True, "0.2.1", release),
    }
    response = TestClient(app).get("/api/v1/orgs/org/release")
    assert response.status_code == status
    members.role_in.assert_called_once_with("org", "u")
    if status == 200:
        assert response.json()["update"]["version"] == "0.3.0"
    else:
        assert "0.2.1" not in response.text


def test_the_environment_switches_the_check_off(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/unused")
    monkeypatch.setenv("ASKBASE_UPDATE_CHECK", "off")
    assert Settings.from_env().update_check is False
    monkeypatch.setenv("ASKBASE_UPDATE_CHECK", "")
    assert Settings.from_env().update_check is True
    monkeypatch.setenv("ASKBASE_UPDATE_CHECK", "maybe")
    with pytest.raises(ValueError, match="on or off"):
        Settings.from_env()
