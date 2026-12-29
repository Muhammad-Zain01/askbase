"""Which tools one answering turn may use. Every turn gets exactly one policy and the registry binds from it.

The workspace Draft follows the Tools page switches, which stay authoritative and are rechecked at dispatch. A turn
on a version uses that version's frozen tools. An evaluation uses the tools of what it tests.
"""
from dataclasses import dataclass, field, replace

from app.schemas.web import VersionTools
from app.tools.runtime import Operation


# Channels where the answer is spoken, and the web capabilities quick enough for one.
VOICE_CHANNELS = ("vapi",)
QUICK_WEB = frozenset({"scraper", "search_web", "search_news"})
# Apps that evaluations leave out. Like Python operations, Monid works in Draft chat only, and each run costs money.
NOT_TESTED = ("monid",)


def setting_key(operation: Operation) -> str:
    """What a tool's guidance and its test setting are saved under. It stays the same across web providers."""
    if operation.kind == "indexed":
        return "knowledge"
    if operation.kind == "web":
        return "web." + operation.operation_id.rsplit(".", 1)[-1]
    return operation.operation_id


@dataclass(frozen=True)
class RemoteChoice:
    """One connector operation. A Draft choice carries the revision reviewed on the Tools page; a frozen one carries
    the definition reviewed when the version was made."""

    connector_id: str
    kind: str
    name: str
    revision: str | None = None
    instructions: str = ""
    definition: dict | None = None

    @property
    def operation_id(self) -> str:
        return f"{self.kind}.{self.connector_id}.{self.name}"


@dataclass(frozen=True)
class ToolPolicy:
    instructions: dict[str, str] = field(default_factory=dict)
    knowledge: bool = True
    # The web capabilities the turn may use, when an active verified provider serves them.
    web: frozenset[str] = frozenset()
    web_call_limit: int = 3
    remote: tuple[RemoteChoice, ...] = ()
    # Python operations switched on. Only the workspace Draft has any.
    python: frozenset[str] = frozenset()
    # True for the workspace Draft: its switches decide what runs and are checked again before every dispatch.
    live: bool = False

    @classmethod
    def frozen(cls, tools: dict) -> "ToolPolicy":
        """A version's tools. They were validated when they were chosen."""
        tools = VersionTools.model_validate(tools)
        return cls(
            instructions=tools.instructions,
            knowledge=tools.knowledge, web=frozenset(tools.web), web_call_limit=tools.web_call_limit,
            remote=tuple(RemoteChoice(item.connector_id, item.kind, item.name, definition=item.definition,
                                      instructions=item.instructions or "")
                         for item in tools.operations),
        )

    def on_a_call(self) -> "ToolPolicy":
        """What a phone call may use of these: nothing that changes data, because a misheard word would be written, and
        no web tool that can outlast the turn."""
        return replace(self, web=self.web & QUICK_WEB, remote=tuple(
            choice for choice in self.remote if choice.definition and choice.definition["request"]["method"] == "GET"))

    def in_a_test(self) -> "ToolPolicy":
        """What an evaluation may use of these."""
        return replace(self, python=frozenset(), remote=tuple(choice for choice in self.remote if choice.kind not in NOT_TESTED))

    def guidance(self, operation: Operation) -> str:
        key = setting_key(operation)
        if operation.kind == "tool":
            for choice in self.remote:
                if choice.operation_id == key:
                    return choice.instructions
            key = "python." + key
        return self.instructions.get(key, "")

    def allows(self, operation: Operation) -> bool:
        if operation.kind == "indexed":
            return self.knowledge
        if operation.kind == "web":
            return operation.operation_id.rsplit(".", 1)[-1] in self.web
        wanted = operation.switch or operation.operation_id
        return wanted in self.python or any(wanted == item.operation_id for item in self.remote)


KNOWLEDGE_ONLY = ToolPolicy()
