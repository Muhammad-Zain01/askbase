"""What an evaluation does with the agent's tools. A tool that changes data is practised until a person says otherwise."""
import hashlib
import json
import unicodedata
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from functools import partial

from app.core.errors import ServiceError
from app.models.tools import DraftConnector
from app.repositories.evaluation_tool_repository import EvaluationToolRepository, connection_hash
from app.schemas.evaluation import (
    DetailCheck, ExpectedTool, RunTool, ToolCheck, ToolExpectation, ToolField, ToolMode, ToolSetting, ToolSettingChange, ToolUse,
)
from app.services.tool_service import ToolService
from app.tools import remote
from app.tools.apps import APPS
from app.tools.policy import NOT_TESTED
from app.tools.practice import Mode, ToolTest
from app.tools.web import LABELS as WEB_LABELS

READS: list[ToolMode] = ["real", "fails", "reply"]
CHANGES: list[ToolMode] = ["real", "works", "fails", "reply"]
# In chat a person must press Delete. A test has no person.
DELETES: list[ToolMode] = ["works", "fails"]

CONFIRM = "Every run will add or change real records. Confirm this to use Real."
TOOLS_CHANGED = "The tools or their test settings changed since this evaluation started. Start a new one."
HOLDS_CREDENTIAL = "This reply holds a saved key or password. Remove it."


@dataclass(frozen=True)
class Tested:
    """A tool of the agent, and what tests may do with it. The first choice of a reading tool and "works" of a changing
    one is what it starts on."""

    key: str
    label: str
    app: str | None
    choices: list[ToolMode]
    connector: DraftConnector | None = None
    name: str = ""

    @property
    def changes_data(self) -> bool:
        return "works" in self.choices

    @property
    def fields(self) -> list[ToolField]:
        """The details a person can expect. Knowledge and web tools have none, because their query is the agent's own."""
        if self.connector is None:
            return []
        labels = remote.field_labels(self.connector.definitions[self.name]["parameters"])
        return [ToolField(name=name, label=label) for name, label in labels.items()]

    @property
    def start(self) -> ToolMode | None:
        return "works" if self.changes_data else next(iter(self.choices), None)

    def setting(self, saved: dict | None) -> ToolSetting:
        """The saved setting while it may be used. A choice this tool cannot have, or Real for a tool that is no longer
        what the person chose it for, is the start value."""
        mode, reply, reset = self.start, None, False
        if saved and saved["mode"] in self.choices:
            reset = (saved["mode"] == "real" and self.changes_data
                     and saved["connection_hash"] != connection_hash(self.connector, self.name))
            if not reset:
                mode, reply = saved["mode"], saved["reply"]
        return ToolSetting(key=self.key, label=self.label, app=self.app, changes_data=self.changes_data,
                           choices=self.choices, mode=mode, reply=reply, reset=reset, fields=self.fields)


KNOWLEDGE = Tested("knowledge", "Knowledge", None, ["real"])


def operation(connector: DraftConnector, name: str) -> Tested:
    """One operation of a connected app or Custom API, as it is saved now."""
    definition = connector.definitions[name]
    choices = CHANGES
    if connector.kind in NOT_TESTED:
        choices = []
    elif definition.get("confirm"):
        choices = DELETES
    elif definition["request"]["method"] == "GET":
        choices = READS
    return Tested(f"{connector.kind}.{connector.id}.{name}", definition.get("label") or connector.name,
                  "Custom API" if connector.kind == "api" else connector.name, choices, connector, name)


def same_detail(key: str, name: str, expected: str, sent: object) -> bool:
    """Whether the agent sent what a person expects. The agent may only send what the message says, so comparing is enough."""
    if isinstance(sent, (int, float)) and not isinstance(sent, bool):
        try:
            return Decimal(expected) == Decimal(str(sent))
        except InvalidOperation:
            return False
    app = APPS.get(key.split(".", 1)[0])

    def plain(value: str) -> str:
        return " ".join(unicodedata.normalize("NFC", app.as_sent(name, value) if app else value).split()).casefold()

    return plain(expected) == plain(str(sent))


def changing_calls(tools: Iterable[RunTool], used: Iterable[ToolUse], *, but: str = "") -> list[str]:
    """The names of the tools that changed data, or would have."""
    changing = {tool.key for tool in tools if tool.changes_data and tool.key != but}
    return list(dict.fromkeys(call.label for call in used if call.accepted and call.key in changing))


def check_tool(expected: ExpectedTool, tools: list[RunTool], used: list[ToolUse], *, exists: bool = True) -> ToolCheck:
    """What was wrong with the tools the agent used, one line each. `tools` are those the agent had. Only accepted calls
    count, so a refused try before a correct one is no problem."""
    if not exists:
        return ToolCheck(problems=[f"{expected.label} is no longer available"])
    calls = [call for call in used if call.accepted]
    problems, details = [], []
    right = [call for call in calls if call.key == expected.key]
    tried = right or [call for call in used if call.key == expected.key]
    if not right:
        problems.append(f"{expected.label} was refused" if tried else f"Did not use {expected.label}")
    if tried:
        # The call that came closest.
        details = min((_details(expected, call.sent) for call in tried), key=lambda found: sum(not item.ok for item in found))
        problems += [f"{item.label} was not sent" if item.sent is None else f"{item.label} was {item.sent} instead of {item.expected}"
                     for item in details if not item.ok]
    made = sum(call.ok for call in right)
    if made > 1 and any(tool.key == expected.key and tool.changes_data for tool in tools):
        problems.append(f"Used {expected.label} {made} times instead of once")
    problems += [f"Also used {label}" for label in changing_calls(tools, used, but=expected.key)]
    return ToolCheck(problems=problems, details=details)


def _details(expected: ExpectedTool, sent: dict) -> list[DetailCheck]:
    found = []
    for name, value in expected.details.items():
        # The model reads `name.first` as `name_first`, so a refused call has that name.
        given = sent.get(name, sent.get(name.replace(".", "_")))
        missing = given in (None, "")
        found.append(DetailCheck(label=remote.words(name), expected=value, sent=None if missing else str(given),
                                 ok=not missing and same_detail(expected.key, name, value, given)))
    return found


class EvaluationTools:
    def __init__(self, repository: EvaluationToolRepository, tools: ToolService):
        self.repository = repository
        self.tools = tools

    def settings(self, org_id: str, user_id: str) -> list[ToolSetting]:
        """Every tool that is on in Draft chat or part of a version."""
        saved = self.repository.saved(org_id)
        listed = [tool.setting(saved.get(tool.key)) for tool in self._listed(org_id)]
        return listed + [
            ToolSetting(key="python." + item["name"], label=item["label"], app="Python", changes_data=False, choices=[], mode=None)
            for item in self.tools.python_tools(org_id, user_id)]

    def _listed(self, org_id: str) -> Iterator[Tested]:
        yield KNOWLEDGE
        catalog = self.tools.web_catalog(org_id)
        providers = {item["id"]: item["name"] for item in catalog["integrations"] if item["verified"]}
        for capability, label in WEB_LABELS.items():
            if catalog[capability] in providers:
                yield Tested("web." + capability, label, providers[catalog[capability]], READS)
        frozen = {(item.connector_id, item.name) for version in self.tools.retrieval.versions.list(org_id)
                  for item in version.tools.operations}
        for connector in self.tools.connectors.catalog(org_id):
            for name in connector.definitions:
                if name in connector.enabled or (connector.id, name) in frozen:
                    yield operation(connector, name)

    def expected(self, org_id: str, wanted: ToolExpectation | None, saved: ExpectedTool | None = None) -> ExpectedTool | None:
        """What a question expects, with the tool's name. A tool that is gone stays on the question that has it."""
        if wanted is None:
            return None
        tool = next((tool for tool in self._listed(org_id) if tool.key == wanted.key and tool.choices), None)
        if tool is None:
            if saved and saved.key == wanted.key:
                return saved
            raise ServiceError(422, "Choose a tool that the agent has.")
        if wanted.details.keys() - {field.name for field in tool.fields}:
            raise ServiceError(422, f"{tool.label} has no such detail.")
        return ExpectedTool(**wanted.model_dump(), label=tool.label)

    def named(self, org_id: str, label: str) -> str:
        """The key of a tool by what people call it, for an agent that suggests a question."""
        found = [tool.key for tool in self._listed(org_id) if tool.choices and tool.label.casefold() == label.strip().casefold()]
        if len(found) != 1:
            raise ServiceError(422, "The agent has no tool with exactly this name." if not found
                               else "Several tools have this name. A person has to choose one.")
        return found[0]

    def check(self, org_id: str, expected: ExpectedTool | None, tools: list[RunTool], used: list[ToolUse]) -> ToolCheck:
        if expected is None:
            return ToolCheck()
        exists = any(tool.key == expected.key for tool in tools) or bool(self.of(org_id, [expected.key]))
        return check_tool(expected, tools, used, exists=exists)

    def save(self, org_id: str, key: str, change: ToolSettingChange) -> ToolSetting:
        tool = next((tool for tool in self._listed(org_id) if tool.key == key), None)
        if tool is None:
            raise ServiceError(404, "Tool not found.")
        if change.mode not in tool.choices:
            raise ServiceError(422, "A tool that deletes is always on Practice." if tool.choices == DELETES
                               else "This tool has no such choice.")
        if tool.changes_data and change.mode == "real" and not change.confirmed:
            raise ServiceError(422, CONFIRM)
        if change.reply:
            self._refuse_credentials(org_id, change.reply)
        self.repository.save(org_id, key, change.mode, change.reply,
                             (tool.connector.id, tool.name) if tool.changes_data else None)
        # Read again: the tool may have changed while this was saved.
        return next(tool for tool in self._listed(org_id) if tool.key == key).setting(self.repository.get(org_id, key))

    def _refuse_credentials(self, org_id: str, reply: str) -> None:
        try:
            remote.protect_secrets(reply, self.tools.saved_secrets(org_id))
        except ServiceError:
            raise ServiceError(422, HOLDS_CREDENTIAL) from None

    def of(self, org_id: str, keys: Iterable[str]) -> list[ToolSetting]:
        """The settings of these tools as they are now. One that is unknown or gone is left out."""
        saved = self.repository.saved(org_id)
        connectors = {(item.kind, item.id): item for item in self.tools.connectors.catalog(org_id)}
        found = []
        for key in keys:
            kind, identifier, name = (*key.split(".", 2), "", "")[:3]
            connector = connectors.get((kind, identifier))
            if key == "knowledge":
                tool = KNOWLEDGE
            elif kind == "web" and identifier in WEB_LABELS and not name:
                tool = Tested(key, WEB_LABELS[identifier], None, READS)
            elif connector and name in connector.definitions:
                tool = operation(connector, name)
            else:
                continue
            found.append(tool.setting(saved.get(key)))
        return found

    def mode(self, org_id: str, key: str) -> Mode:
        """What a test does with this tool now. A tool that is unknown or gone is never Real."""
        setting = next(iter(self.of(org_id, [key])), None)
        return Mode(setting.mode, setting.reply) if setting and setting.mode else Mode("fails")

    def for_run(self, org_id: str, keys: Iterable[str]) -> tuple[list[RunTool], str]:
        """The tools of a run with their settings, and a hash that changes with any of them."""
        settings = self.of(org_id, keys)
        used = json.dumps([(item.key, item.mode, item.reply) for item in settings])
        return [RunTool(**item.model_dump(include=set(RunTool.model_fields))) for item in settings], hashlib.sha256(used.encode()).hexdigest()

    def test(self, org_id: str, run_id: str, question_id: str, tools: Iterable[RunTool]) -> ToolTest:
        """What one question of a run may do. A tool is Real only when the run began with that and it still is."""
        started = {tool.key: tool.mode for tool in tools}

        def setting(key: str) -> Mode:
            mode = self.mode(org_id, key)
            if mode.name != started.get(key):
                raise ServiceError(409, TOOLS_CHANGED)
            return mode

        return ToolTest(setting, partial(self.repository.remember_change, org_id, run_id, question_id))

    def changed(self, org_id: str, run_id: str) -> set[str]:
        """The questions of a run that may have made a real change."""
        return self.repository.changed(org_id, run_id)
