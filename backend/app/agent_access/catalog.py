"""The list of tools an agent can use, and the one function that checks and runs them."""
import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from functools import cached_property

from pydantic import BaseModel, ValidationError
from sqlalchemy.exc import SQLAlchemyError

from app.controllers.evaluation_controller import EvaluationController
from app.controllers.jobs_controller import JobsController
from app.controllers.rag_controller import RagController
from app.controllers.source_controller import SourceController
from app.core.errors import ServiceError, failure_kind, safe_error_message
from app.repositories.key_action_repository import KeyActionRepository
from app.schemas.agent_access import Changed, Input, Page
from app.schemas.keys import PERMISSIONS, Permission
from app.services.assistant_service import AssistantService
from app.services.channel_service import ChannelService
from app.services.dashboard_service import DashboardService
from app.services.history_service import HistoryService
from app.services.key_service import WorkspaceAccess
from app.services.tool_service import ToolService
from app.services.version_service import VersionService

logger = logging.getLogger("uvicorn.error")

# A longer answer would fill the agent's memory and cost its owner money.
MAX_RESULT = 40_000


@dataclass(frozen=True, slots=True)
class Workspace:
    """What a tool may use: the same services and controllers as the dashboard."""

    dashboard: DashboardService
    history: HistoryService
    assistants: AssistantService
    versions: VersionService
    channels: ChannelService
    tools: ToolService
    sources: SourceController
    documents: RagController
    jobs: JobsController
    evaluations: EvaluationController


@dataclass(frozen=True)
class AgentTool:
    name: str
    permission: Permission
    description: str
    input: type[Input]
    run: Callable[[Workspace, WorkspaceAccess, Input], BaseModel]
    # What the record of a change names, from the checked input. A tool without it only reads.
    target: Callable[[Input], str] | None = None
    # True when it takes something away or changes what visitors get.
    destructive: bool = False
    # How often one key may use it in a day.
    daily: int | None = None

    @cached_property
    def schema(self) -> dict:
        return self.input.model_json_schema()


@dataclass(frozen=True, slots=True)
class Outcome:
    text: str
    failed: bool = False


class Catalog:
    def __init__(self, workspace: Workspace, actions: KeyActionRepository, tools: Iterable[AgentTool]):
        self.workspace = workspace
        self.actions = actions
        self.tools: dict[str, AgentTool] = {}
        for tool in tools:
            if tool.permission not in PERMISSIONS:
                raise RuntimeError(f"The agent tool {tool.name} does not name a known permission.")
            if (tool.target is None) != tool.permission.endswith(".read"):
                raise RuntimeError(f"The agent tool {tool.name} must record its changes, and only if it makes some.")
            if tool.name in self.tools:
                raise RuntimeError(f"Two agent tools are called {tool.name}.")
            self.tools[tool.name] = tool

    def allowed(self, access: WorkspaceAccess) -> list[AgentTool]:
        return [tool for tool in self.tools.values() if tool.permission in access.permissions]

    def call(self, access: WorkspaceAccess, name: str, arguments: dict | None) -> Outcome:
        """Runs one tool. The permission is checked here on every call, whatever the agent was shown."""
        tool = self.tools.get(name)
        if tool is None or tool.permission not in access.permissions:
            return Outcome("This key cannot use a tool with that name.", failed=True)
        try:
            body = tool.input.model_validate(arguments or {})
        except ValidationError as error:
            return Outcome(mistakes(error), failed=True)
        try:
            return Outcome(fit(tool.run(self.workspace, access, body) if tool.target is None else self.change(tool, access, body)))
        except Exception as error:
            if not isinstance(error, ServiceError):
                logger.warning("Agent tool failed tool=%s category=%s", tool.name, failure_kind(error))
            return Outcome(safe_error_message(error), failed=True)

    def change(self, tool: AgentTool, access: WorkspaceAccess, body: Input) -> Changed:
        """Writes the change down, makes it, then notes how it ended. Without the first there is no change."""
        try:
            action = self.actions.start(access.org_id, access.key_id, tool.name, tool.target(body))
        except SQLAlchemyError as error:
            logger.warning("An agent's change could not be recorded tool=%s: %s", tool.name, type(error).__name__)
            raise ServiceError(503, "The change was not made, because it could not be recorded. Try again shortly.") from None
        status, target = "failed", None
        try:
            if tool.daily is not None and self.actions.today(access.org_id, access.key_id, tool.name) > tool.daily:
                raise ServiceError(429, f"This key may do this {tool.daily} times a day. Try again tomorrow.")
            output = tool.run(self.workspace, access, body)
            status, target = "done", output.target
            return output
        finally:
            try:
                self.actions.finish(access.org_id, action, status, target)
            except SQLAlchemyError as error:
                # The change is made or refused by now. The record keeps saying "started".
                logger.warning("The end of an agent's change was not recorded tool=%s: %s", tool.name, type(error).__name__)


def mistakes(error: ValidationError) -> str:
    """What to correct, without repeating the values that were sent."""
    lines = [f"{'.'.join(map(str, item['loc'])) or 'arguments'}: {item['msg'].removeprefix('Value error, ')}"
             for item in error.errors(include_input=False, include_url=False, include_context=False)]
    return "Correct these arguments. " + " ".join(lines[:10])


def fit(output: BaseModel) -> str:
    """The result as text, within the limit. A list gives up its last items and says where to go on."""
    text = output.model_dump_json()
    while len(text) > MAX_RESULT and isinstance(output, Page) and len(output.items) > 1:
        kept = max(1, min(len(output.items) - 1, len(output.items) * MAX_RESULT // len(text)))
        output = output.model_copy(update={
            "items": output.items[:kept],
            "next_offset": None if output.offset is None else output.offset + kept,
            "note": "The result was too long, so its last items were left out."})
        text = output.model_dump_json()
    if len(text) > MAX_RESULT:
        raise ServiceError(413, "The result is too long. Ask for one item or a shorter list.")
    return text
