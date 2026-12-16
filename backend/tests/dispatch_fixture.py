"""Observe the production registry without adding operations or changing authorization."""
from collections import Counter
from contextlib import contextmanager
from dataclasses import replace
from threading import Event
from unittest.mock import patch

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
            raise TimeoutError("The test did not release the paused turn")
        return date_call()


def date_call() -> dict:
    return call("date_difference", start="2024-02-28", end="2024-03-01")


class ControlledProvider(ProviderHandler):
    """The synchronization channel is on the synthetic model server, outside the application."""

    def do_GET(self) -> None:
        pause = self.server.scripts.get(self.path.removeprefix("/wait/"))
        self.send_response(204 if isinstance(pause, PausedCall) and pause.arrived.wait(15) else 408)
        self.end_headers()

    def do_POST(self) -> None:
        if not self.path.startswith("/resume/"):
            return super().do_POST()
        pause = self.server.scripts[self.path.removeprefix("/resume/")]
        pause.resume.set()
        self.send_response(204)
        self.end_headers()


def race_scripts() -> dict:
    return {"disable": PausedCall(), "remove": PausedCall(), "allowed": [date_call(), final("Two days [1]", [1])]}


@contextmanager
def observe_dispatch(case: str, *, worker: bool = False):
    if case not in ("E3-B", "E3-D"):
        yield
        return
    if case == "E3-D":
        expected = {"retrieve_knowledge": 1 if worker else 5}
    else:
        expected = {} if worker else {"date_difference": 1}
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
    if case == "E3-B":
        assert offered == [{"retrieve_knowledge", "date_difference"}] * 4, offered
    if case == "E3-D":
        mixed, *protected = offered
        assert {"date_difference", "retrieve_knowledge", "search_web"} <= mixed
        assert len(mixed) == 5 and all(any(name.startswith(prefix) for name in mixed) for prefix in ("mcp_", "api_"))
        assert protected == [{"retrieve_knowledge"}] * 12, protected
