"""Installer tests run in a throwaway checkout and never start containers."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
from unittest.mock import patch

import pytest

from app.core.config import Settings


ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.skipif(not shutil.which("docker"), reason="Docker Compose is unavailable")
def test_compose_only_exposes_local_application_services(tmp_path):
    shutil.copy(ROOT / "compose.yaml", tmp_path)
    shutil.copy(ROOT / ".env.example", tmp_path / ".env")
    with (tmp_path / ".env").open("a") as env:
        env.write("\nFORWARDED_ALLOW_IPS=192.0.2.1\n")
    result = subprocess.run(
        ["docker", "compose", "-p", "askbase-test", "-f", "compose.yaml", "--profile", "*",
         "config", "--format", "json"],
        cwd=tmp_path, capture_output=True, text=True, check=True, timeout=15,
    )
    config = json.loads(result.stdout)
    services = config["services"]
    assert set(services) == {"backend", "worker", "postgres", "migrate", "redis", "qdrant", "snapshot"}
    assert services["snapshot"]["profiles"] == ["maintenance"]
    assert set(config["networks"]) == {"default"}
    assert set(config["volumes"]) == {"postgres_data", "redis_data", "qdrant_data"}
    assert services["backend"]["environment"]["FORWARDED_ALLOW_IPS"] == "192.0.2.1"
    assert services["migrate"]["depends_on"]["postgres"]["condition"] == "service_healthy"
    assert services["backend"]["depends_on"]["migrate"]["condition"] == "service_completed_successfully"
    assert services["worker"]["depends_on"]["backend"]["condition"] == "service_healthy"
    assert services["migrate"]["command"] == ["python", "-m", "alembic", "upgrade", "head"]
    assert len({services[key]["environment"]["DATABASE_URL"] for key in ("migrate", "backend", "worker")}) == 1
    for service in services.values():
        assert all(port["host_ip"] == "127.0.0.1" for port in service.get("ports", []))


@pytest.fixture
def checkout(tmp_path):
    # No valid Compose file, even if a real Docker binary is accidentally used.
    (tmp_path / "compose.yaml").write_text("test-only: true")
    for name in ("setup.sh", ".env.example"):
        shutil.copy(ROOT / name, tmp_path)
    shutil.copytree(ROOT / "deploy", tmp_path / "deploy")
    docker = tmp_path / "docker"
    docker.write_text("""#!/usr/bin/env bash
echo "$*" >> calls
case "$*" in
  "volume ls "*) echo "${EXISTING_VOLUME:-}" ;;
  "compose up --help") echo --wait-timeout ;;
  *"build backend") exit "${BUILD_ERROR:-0}" ;;
  *"up -d"*) exit "${UP_ERROR:-0}" ;;
  *"ps --status running -q"*) echo active ;;
  *"run --rm"*) echo invalid-archive ;;
esac
""")
    docker.chmod(0o700)
    return tmp_path


def run(root, *args, **options):
    return subprocess.run(
        [str(root / "setup.sh"), *args], cwd=root.parent,
        env={"PATH": f"{root}:/usr/bin:/bin", **options},
        stdin=subprocess.DEVNULL, text=True, capture_output=True, timeout=10,
    )


def test_repeat_install_preserves_data_and_settings(checkout):
    assert run(checkout).returncode == 0
    env = checkout / ".env"
    assert env.stat().st_mode & 0o077 == 0
    assert (checkout / "data").is_dir()
    (checkout / "data/keep").write_text("keep")
    password, = [line for line in env.read_text().splitlines() if line.startswith("ASKBASE_DB_PASSWORD=")]
    assert len(password.split("=")[1]) == 64
    text = password + "\nCOMPOSE_PROJECT_NAME=my_existing_volumes\nCUSTOM=$(touch unsafe)\n"
    env.write_text(text)
    assert run(checkout).returncode == 0
    assert env.read_text() == text
    assert not (checkout / "unsafe").exists()
    assert (checkout / "data/keep").read_text() == "keep"
    calls = (checkout / "calls").read_text()
    assert "build backend" in calls and "--wait --wait-timeout" in calls
    assert "down" not in calls


@pytest.mark.parametrize("option, message", [("BUILD_ERROR", "Image build failed"), ("UP_ERROR", "did not become ready")])
def test_failure_never_claims_success(checkout, option, message):
    result = run(checkout, **{option: "1"})
    assert result.returncode != 0 and message in result.stderr
    assert "AskBase is running" not in result.stdout


def test_occupied_port_and_bad_settings_stop_before_build(checkout):
    docker = checkout / "docker"
    docker.write_text(docker.read_text().replace("echo active", ":"))
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        result = run(checkout, ASKBASE_PORT=str(listener.getsockname()[1]))
        assert result.returncode != 0 and "already in use" in result.stderr
    (checkout / ".env").write_text("SESSION_DAYS=invalid\n")
    assert "SESSION_DAYS" in run(checkout).stderr
    docker.write_text(docker.read_text().replace('*) : ;;', '*) echo active ;;'))
    (checkout / ".env").write_text("ASKBASE_PORT=6333\n")
    assert "more than one service" in run(checkout).stderr
    assert "build backend" not in (checkout / "calls").read_text()


def test_installer_does_not_manage_public_endpoints(checkout):
    assert "https" not in run(checkout, "help").stdout
    assert run(checkout, "https", "docs.example.org").returncode != 0
    assert not (checkout / "calls").exists()
    assert not (checkout / ".env").exists()

    config = "ASKBASE_DB_PASSWORD=example\nASKBASE_PUBLIC_URL=https://docs.example.org\nFORWARDED_ALLOW_IPS=192.0.2.1\n"
    (checkout / ".env").write_text(config)
    curl = checkout / "curl"
    curl.write_text("#!/bin/sh\ntouch contacted-host\nexit 1\n")
    curl.chmod(0o700)
    result = run(checkout)
    assert result.returncode == 0, result.stderr
    assert not (checkout / "contacted-host").exists()
    assert (checkout / ".env").read_text() == config
    assert "--profile" not in (checkout / "calls").read_text()


def test_missing_password_for_initialized_volume_is_not_replaced(checkout):
    (checkout / ".env").write_text("COMPOSE_PROJECT_NAME=previous\n")
    result = run(checkout, EXISTING_VOLUME="previous_postgres_data")
    assert result.returncode != 0 and "Restore ASKBASE_DB_PASSWORD" in result.stderr
    assert "ASKBASE_DB_PASSWORD" not in (checkout / ".env").read_text()
    assert "build backend" not in (checkout / "calls").read_text()


def test_backup_refuses_to_omit_external_database(checkout):
    assert run(checkout).returncode == 0
    result = run(checkout, "backup", DATABASE_URL="postgresql://db/other")
    assert result.returncode != 0 and "separately" in result.stderr
    assert "compose.yaml stop" not in (checkout / "calls").read_text()


def test_failed_backup_restarts_previous_stack(checkout):
    assert run(checkout).returncode == 0
    assert run(checkout, "backup").returncode != 0
    assert (checkout / "calls").read_text().rstrip().endswith("compose -f compose.yaml start postgres redis qdrant backend worker")
    assert not list((checkout / "backups").iterdir())


def test_login_settings_are_applied_without_printing_invalid_values():
    # macOS temporary directories already contain the word "private".
    marker = "test-login-credential-sentinel"
    with patch("app.core.config.load_dotenv"), patch.dict(os.environ, {
        "DATABASE_URL": f"postgresql://example:{marker}@localhost/test",
        "SESSION_DAYS": "7", "SIGN_IN_AUDIT_DAYS": "14", "LOGIN_RATE_LIMIT": "3",
    }, clear=True):
        settings = Settings.from_env()
        assert marker in settings.database_url
        assert marker not in repr(settings)
        assert (settings.session_days, settings.sign_in_audit_days, settings.login_rate_limit) == (7, 14, 3)
        os.environ["LOGIN_RATE_LIMIT"] = "bad-input"
        with pytest.raises(ValueError, match=r"^LOGIN_RATE_LIMIT must be a positive integer\.$"):
            Settings.from_env()
