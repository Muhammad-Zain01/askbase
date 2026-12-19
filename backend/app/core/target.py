"""Which knowledge a question is answered from. The storage layer never sees this: it takes snapshot numbers."""
from dataclasses import dataclass
from typing import Literal

from app.core.errors import ServiceError


@dataclass(frozen=True)
class Target:
    """Which knowledge a question is answered from: the draft, one version, or the newest version. `latest` is a
    request: it is resolved to a version number before any collection is read."""

    kind: Literal["draft", "version", "latest"]
    version: int | None = None

    @classmethod
    def draft(cls) -> "Target":
        return cls("draft")

    @classmethod
    def latest(cls) -> "Target":
        return cls("latest")

    @classmethod
    def of_version(cls, number: int) -> "Target":
        return cls("version", number)

    @classmethod
    def parse(cls, value: str) -> "Target":
        """The text form used in requests and saved reports: `draft`, `latest` or `v<N>`."""
        if value in ("draft", "latest"):
            return cls(value)
        if value.startswith("v") and value[1:].isdigit() and int(value[1:]) > 0:
            return cls.of_version(int(value[1:]))
        raise ServiceError(422, "Use draft, latest or a version such as v2.")

    def __str__(self) -> str:
        return f"v{self.version}" if self.kind == "version" else self.kind
