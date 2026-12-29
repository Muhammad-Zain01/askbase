"""The tools of an evaluation: which calls really leave the server, and what the agent tried.

Two locks keep a practice call inside. `stops` answers it before any key is read. `require_real` and `before_change` ask
for the setting again right before a request leaves, so one mistake cannot send anything."""
from collections.abc import Callable
from dataclasses import dataclass, field

from app.core.errors import ServiceError
from app.schemas.evaluation import ToolMode, ToolUse
from app.tools.apps.errors import TOOL_FAILED, Notice
from app.tools.outbound import UNREACHABLE

HELD_BACK = "This tool is on Practice, so nothing was sent."
# What the real calls of tests count under, so that they never use up what visitors may ask of the same services.
TEST_LIMIT = "evaluation_tools"


class ToolDown(ServiceError):
    """The service of a tool on Real does not work. It says nothing about the agent, so its answer is not graded."""

    def __init__(self, label: str):
        super().__init__(502, f"{label} did not work, because its service could not be reached or refused the key.")


@dataclass(frozen=True)
class Mode:
    name: ToolMode
    reply: str | None = None


def never_real(_key: str) -> Mode:
    return Mode("fails")


def refuse_change() -> None:
    raise ServiceError(409, HELD_BACK)


@dataclass
class ToolTest:
    """What one question of an evaluation may do with its tools. Only an evaluation turn has one, and without more to go
    by it sends nothing."""

    # The setting of a tool as it is now. It is Practice when a changing tool is not what a person set to Real.
    setting: Callable[[str], Mode] = never_real
    # Saves that this question is about to make a real change. When it raises, nothing is sent.
    remember_change: Callable[[], None] = refuse_change
    calls: list[ToolUse] = field(default_factory=list)
    # The model's own reply. AskBase may show customers another text.
    reply: str | None = None

    def use(self, key: str, label: str, sent: dict) -> tuple[ToolUse, Mode]:
        """Records a call the agent made, with the details it filled in."""
        mode = self.setting(key)
        call = ToolUse(key=key, label=label, mode=mode.name, sent=sent)
        self.calls.append(call)
        return call, mode

    def refused(self, key: str, label: str, sent: dict, reason: str) -> None:
        """Records a call that the normal checks refused, so the report shows what the agent tried."""
        self.use(key, label, sent)[0].returned = reason

    @staticmethod
    def stops(mode: Mode) -> bool:
        """The first lock. A call on Practice gets a practice reply, and nothing of it is prepared for sending."""
        if mode.name == "fails":
            # What the agent reads when a real service is down.
            raise Notice(f"{UNREACHABLE} {TOOL_FAILED}")
        return mode.name != "real"

    def require_real(self, key: str) -> None:
        """The second lock, before every request of a tool."""
        if self.setting(key).name != "real":
            raise ServiceError(409, HELD_BACK)

    def before_change(self, key: str) -> None:
        """The second lock, right before a change leaves."""
        self.require_real(key)
        self.remember_change()
