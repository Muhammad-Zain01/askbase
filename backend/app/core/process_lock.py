"""Lock ordering: publication -> corpus -> alias switch, or ingestion mutations -> corpus.
Readers share a separate descriptor. Never upgrade a shared lock or wait inside a DB transaction.
"""
import fcntl
from contextlib import contextmanager

from pathlib import Path
from threading import Lock, RLock
from typing import BinaryIO

from app.core.errors import ServiceError


class ProcessLock:
    """A reentrant lock for threads and processes sharing the same local data directory."""

    def __init__(self, path: Path):
        self.path = path
        self._thread_lock = RLock()
        self._file: BinaryIO | None = None
        self._depth = 0

    def acquire(self, blocking: bool = True) -> bool:
        if not self._thread_lock.acquire(blocking=blocking):
            return False
        if self._depth:
            self._depth += 1
            return True

        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            file = self.path.open("a+b")
            try:
                flags = fcntl.LOCK_EX if blocking else fcntl.LOCK_EX | fcntl.LOCK_NB
                fcntl.flock(file.fileno(), flags)
            except BaseException:
                file.close()
                raise
        except BlockingIOError:
            self._thread_lock.release()
            return False
        except BaseException:
            self._thread_lock.release()
            raise

        self._file = file
        self._depth = 1
        return True

    def release(self) -> None:
        self._depth -= 1
        try:
            if self._depth == 0:
                file, self._file = self._file, None
                file.close()  # Closing the descriptor also releases flock.
        finally:
            self._thread_lock.release()

    @contextmanager
    def reader(self, *, blocking=False):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a+b") as handle:
            try:
                fcntl.flock(handle, fcntl.LOCK_SH if blocking else fcntl.LOCK_SH | fcntl.LOCK_NB)
            except BlockingIOError as exc:
                raise ServiceError(409, "The index is changing. Try again shortly.") from exc
            yield

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, *exc):
        self.release()


class OrgLocks:
    """One `ProcessLock` per organization, so one organization's work never blocks another's."""

    def __init__(self, directory: Path, name: str):
        self.directory = directory
        self.name = name
        self._guard = Lock()
        self._locks: dict[str, ProcessLock] = {}

    def __call__(self, org_id: str) -> ProcessLock:
        with self._guard:
            if org_id not in self._locks:
                self._locks[org_id] = ProcessLock(self.directory / f"{self.name}-{org_id}.lock")
            return self._locks[org_id]
