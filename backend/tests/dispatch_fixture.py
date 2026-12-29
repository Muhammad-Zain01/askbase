"""Observe the production registry without adding operations or changing authorization."""
from collections import Counter
from contextlib import contextmanager
from dataclasses import replace
from threading import Event
from unittest.mock import patch

from app.agent_events.wire import Events
from app.tools.registry import ToolRegistry
from support import ProviderHandler, call, final


class PausedCall:
    """Hold only the first scripted model reply until a second browser session changes access."""

    def __init__(self) -> None:
        self.arrived = Event()
        self.resume = Event()

    def __getitem__(self, index: int) -> dict:
        assert index == 0
        self.arrived.set()
        if not self.resume.wait(20):
            raise TimeoutError("The test did not version the paused turn")
        return date_call()


def date_call() -> dict:
    return call("day_count", start="2024-02-28", end="2024-03-01")


class PausedAnswer(PausedCall):
    """Stop between a real retrieval and the final reply."""

    def __init__(self):
        super().__init__()
        self.cancelled = Event()

    def __getitem__(self, index: int) -> dict:
        if index == 0:
            return call("retrieve_knowledge", query="policy")
        assert index == 1
        self.arrived.set()
        if not self.resume.wait(25):
            raise TimeoutError("The test did not version the paused answer")
        return final("Interrupted [1]", [1])


@contextmanager
def observe_cancellation(provider):
    """A disconnected client cannot observe the terminal frame. Check server emission separately."""
    terminal = []
    emit = Events.emit

    def observe(events, kind, **data):
        emit(events, kind, **data)
        if kind in ("run.completed", "run.cancelled", "run.failed"):
            terminal.append((events.run, kind))
        if kind == "run.cancelled":
            provider.scripts["disconnect" if events.public else "stop"].cancelled.set()

    with patch.object(Events, "emit", observe):
        yield terminal


class ControlledProvider(ProviderHandler):
    """The synchronization channel is on the synthetic model server, outside the application."""

    def do_GET(self) -> None:
        if self.path.startswith("/api/v1/"):
            return super().do_GET()
        action, _, key = self.path.lstrip("/").partition("/")
        pause = self.server.scripts.get(key)
        barrier = None
        if action == "wait" and isinstance(pause, PausedCall):
            barrier = pause.arrived
        if action == "cancelled" and isinstance(pause, PausedAnswer):
            barrier = pause.cancelled
        self.send_response(204 if barrier and barrier.wait(12) else 408)
        self.end_headers()

    def do_POST(self) -> None:
        if not self.path.startswith("/resume/"):
            try:
                return super().do_POST()
            except (BrokenPipeError, ConnectionResetError):
                if not any(isinstance(p, PausedAnswer) and p.cancelled.is_set() for p in self.server.scripts.values()):
                    raise
                return
        pause = self.server.scripts[self.path.removeprefix("/resume/")]
        pause.resume.set()
        self.send_response(204)
        self.end_headers()


def race_scripts() -> dict:
    return {"disable": PausedCall(), "remove": PausedCall(), "allowed": [date_call(), final("Two days [1]", [1])]}


@contextmanager
def observe_dispatch(case: str, *, worker: bool = False):
    if case not in ("E3-B", "E3-D", "E4-A", "E4-B", "E4-C", "E4-D"):
        yield
        return
    if case == "E4-D":
        expected = {"retrieve_knowledge": 2} if worker else {"retrieve_knowledge": 9, "day_count": 1}
    elif case == "E4-C":
        expected = {} if worker else {"retrieve_knowledge": 4}
    elif case == "E4-B":
        expected = {} if worker else {"day_count": 2, "retrieve_knowledge": 4}
    elif case == "E3-D":
        expected = {"retrieve_knowledge": 1 if worker else 5}
    else:
        expected = {} if worker else {"day_count": 1}
    with expect_dispatch(expected, "Worker" if worker else "API"):
        yield


@contextmanager
def expect_dispatch(expected: dict[str, int], label: str):
    """Count independently at successful batch authorization and actual handler entry."""
    allowed = Counter()
    executed = Counter()
    bind = ToolRegistry.bind
    prepare = ToolRegistry.prepare

    def record_batch(registry, calls):
        prepare(registry, calls)
        if not registry.rejection:
            allowed.update(item["name"] for item in calls)

    def record_handler(registry, operation):
        async def execute(args):
            executed[operation.name] += 1
            return await operation.execute(args)

        return bind(registry, replace(operation, execute=execute))

    with patch.object(ToolRegistry, "prepare", record_batch), patch.object(ToolRegistry, "bind", record_handler):
        yield
    print(label, "allowed", dict(allowed), "executed", dict(executed))
    assert allowed == executed == expected


def check_offers(case: str, requests: list) -> None:
    offered = [
        {tool["function"]["name"] for tool in body.get("tools", [])}
        for path, body in requests if path.endswith("/chat/completions")
    ]
    if case == "E4-A":
        assert offered == [{"day_count"}] * 2 + [set(), set()], offered
    if case == "E3-B":
        assert offered == [{"retrieve_knowledge", "day_count"}] * 4, offered
    if case == "E3-D":
        mixed, *protected = offered
        assert {"day_count", "retrieve_knowledge", "search_web"} <= mixed
        assert len(mixed) == 5 and sum(name.startswith("api_") for name in mixed) == 2
        # The last answer is an evaluation of the Draft: it has the Draft's tools, without the registered Python operation.
        tested = mixed - {"day_count"}
        assert protected == [{"retrieve_knowledge"}] * 10 + [tested] * 2 + [set()], protected  # The judge has no tools.
