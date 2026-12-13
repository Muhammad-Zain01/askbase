"""Installer tests run in a throwaway checkout and never access the user's Docker daemon."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
from unittest.mock import patch

import pytest

from app.core.config import Settings


ROOT = Path(__file__).resolve().parents[2]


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
  "compose up --help") echo --wait-timeout ;;
  *"build backend") exit "${BUILD_ERROR:-0}" ;;
  *"up -d"*) exit "${UP_ERROR:-0}" ;;
  *"ps --status running -q"*) echo active ;;
  *"exec -T backend"*) exit "${OWNER_MISSING:-0}" ;;
  *"run --rm"*) echo invalid-archive ;;
esac
""")
    docker.chmod(0o700)
    curl = tmp_path / "curl"
    curl.write_text("#!/bin/sh\nexit 0\n")
    curl.chmod(0o700)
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
    text = "COMPOSE_PROJECT_NAME=my_existing_volumes\nCUSTOM=$(touch unsafe)\n"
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


def test_https_is_explicit_and_requires_an_owner(checkout):
    assert run(checkout, "https", "host/path").returncode != 0
    assert not (checkout / "calls").exists()
    assert run(checkout).returncode == 0
    args = ("https", "docs.example.org")
    assert run(checkout, *args, OWNER_MISSING="1").returncode != 0
    assert "pull caddy" not in (checkout / "calls").read_text()
    assert run(checkout, *args).returncode == 0
    config = (checkout / ".env").read_text()
    assert "COMPOSE_PROFILES=https" in config
    assert "ASKBASE_PUBLIC_URL=https://docs.example.org" in config


def test_failed_backup_restarts_previous_stack(checkout):
    assert run(checkout).returncode == 0
    (checkout / "data/rag.sqlite3").write_text("fixture")
    assert run(checkout, "backup").returncode != 0
    assert (checkout / "calls").read_text().rstrip().endswith("compose -f compose.yaml start")
    assert not list((checkout / "backups").iterdir())


def test_login_settings_are_applied_without_printing_invalid_values():
    with patch("app.core.config.load_dotenv"), patch.dict(os.environ, {
        "SESSION_DAYS": "7", "SIGN_IN_AUDIT_DAYS": "14", "LOGIN_RATE_LIMIT": "3",
    }, clear=True):
        settings = Settings.from_env()
        assert (settings.session_days, settings.sign_in_audit_days, settings.login_rate_limit) == (7, 14, 3)
        os.environ["LOGIN_RATE_LIMIT"] = "bad-input"
        with pytest.raises(ValueError, match=r"^LOGIN_RATE_LIMIT must be a positive integer\.$"):
            Settings.from_env()
