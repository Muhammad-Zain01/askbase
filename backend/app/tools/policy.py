"""Which tools one answering turn may use. Every turn gets exactly one policy and the registry binds from it.

The workspace Draft follows the Tools page switches, which stay authoritative and are rechecked at dispatch. A turn
on a version uses that version's frozen tools. Everything else, evaluations included, reads the knowledge only.
"""
from dataclasses import dataclass

from app.schemas.web import VersionTools
from app.tools.runtime import Operation


@dataclass(frozen=True)
class RemoteChoice:
    """One connector operation. A Draft choice carries the revision reviewed on the Tools page; a frozen one carries
    the definition reviewed when the version was made."""

    connector_id: str
    kind: str
    name: str
    revision: str | None = None
    definition: dict | None = None

    @property
    def operation_id(self) -> str:
        return f"{self.kind}.{self.connector_id}.{self.name}"


@dataclass(frozen=True)
class ToolPolicy:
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
        """A version's tools. They were validated when the version was made and never change afterwards."""
        tools = VersionTools.model_validate(tools)
        return cls(
            knowledge=tools.knowledge, web=frozenset(tools.web), web_call_limit=tools.web_call_limit,
            remote=tuple(RemoteChoice(item.connector_id, item.kind, item.name, definition=item.definition)
                         for item in tools.operations),
        )

    def allows(self, operation: Operation) -> bool:
        if operation.kind == "indexed":
            return self.knowledge
        if operation.kind == "web":
            return operation.operation_id.rsplit(".", 1)[-1] in self.web
        return operation.operation_id in self.python or any(operation.operation_id == item.operation_id for item in self.remote)


KNOWLEDGE_ONLY = ToolPolicy()
