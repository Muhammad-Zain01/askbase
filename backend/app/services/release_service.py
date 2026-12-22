import re
import time
from collections.abc import Callable
from pathlib import Path
from threading import Lock

import httpx

from app.schemas.release import Release, ReleaseStatus

REPOSITORY = "Muhammad-Zain01/askbase"
VERSION_FILE = Path(__file__).resolve().parents[3] / "VERSION"
DAY = 24 * 60 * 60
RETRY = 60 * 60
MAX_NOTES = 20_000


def parse(version: str) -> tuple[int, ...]:
    """A stable X.Y.Z version, with or without a leading v."""
    match = re.fullmatch(r"v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})", version.strip(), re.ASCII)
    if not match:
        raise ValueError("Not a stable version.")
    return tuple(map(int, match.groups()))


def latest_release() -> Release:
    """GitHub's newest stable release. The request says nothing about this installation, not even its version."""
    response = httpx.get(f"https://api.github.com/repos/{REPOSITORY}/releases/latest", timeout=5, follow_redirects=True,
                         headers={"Accept": "application/vnd.github+json", "User-Agent": "AskBase"})
    response.raise_for_status()
    body = response.json()
    version = ".".join(map(str, parse(body["tag_name"])))
    # The publishing workflow ends the notes with the image digest, which ./setup.sh update does not use.
    notes = (body["body"] or "").replace("\r\n", "\n").split("\n## Docker image", 1)[0].strip()
    return Release(version=version, published_at=body["published_at"], notes=notes[:MAX_NOTES],
                   url=f"https://github.com/{REPOSITORY}/releases/tag/v{version}")


class ReleaseService:
    """Compares this installation with the newest release. It asks at most once a day, when an administrator has the
    workspace open, and keeps the last answer when GitHub cannot be reached."""

    def __init__(self, enabled: bool, current: str | None = None, fetch: Callable[[], Release] = latest_release,
                 clock: Callable[[], float] = time.monotonic):
        self.enabled = enabled
        self.current = current or VERSION_FILE.read_text().strip()
        self.fetch = fetch
        self.clock = clock
        self.latest: Release | None = None
        self.next_check: float | None = None
        self.checking = Lock()

    def status(self) -> ReleaseStatus:
        if self.enabled:
            self._refresh()
        latest = self.latest
        newer = latest is not None and parse(latest.version) > parse(self.current)
        return ReleaseStatus(current=self.current, update=latest if newer else None)

    def _refresh(self) -> None:
        # One request checks. Any other arriving meanwhile answers with what is already known.
        if not self.checking.acquire(blocking=False):
            return
        try:
            if self.next_check is not None and self.clock() < self.next_check:
                return
            try:
                self.latest = self.fetch()
                self.next_check = self.clock() + DAY
            except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
                self.next_check = self.clock() + RETRY
        finally:
            self.checking.release()
