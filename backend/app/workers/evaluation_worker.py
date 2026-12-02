"""Compatibility entry point for existing local worker commands."""

from app.core.config import Settings
from app.workers.worker import run_worker


if __name__ == "__main__":
    run_worker(Settings.from_env())
