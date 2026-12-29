"""What a version has as its tools: chosen when it is made or later on its page, each frozen as it was reviewed then."""
from copy import deepcopy

from app.core.errors import ServiceError
from app.models.tools import WEB_FIELDS
from app.repositories.connector_repository import ConnectorRepository
from app.repositories.tool_repository import ToolRepository
from app.schemas.version import ToolChoice
from app.schemas.web import VersionTools


class ToolFreezer:
    def __init__(self, tools: ToolRepository, connectors: ConnectorRepository):
        self.tools = tools
        self.connectors = connectors

    def change(self, org_id: str, choice: ToolChoice, current: dict) -> dict:
        """The tools of a version that is being edited. What stays is kept exactly as it was, so adding one tool never
        changes what another one sends. To take a changed definition, remove the operation and add it again."""
        return self.freeze(org_id, choice, current, adopt=False)

    def freeze(self, org_id: str, choice: ToolChoice | None, source: dict | None = None, *, adopt: bool = True) -> dict:
        """Validated like the Tools page. Without a choice a new version reads the knowledge only and a version saved
        from another keeps that version's tools. A chosen capability the source had is kept, and so is a chosen
        operation that is unchanged or gone from Tools. A changed operation is frozen as it is now, and like anything
        new it must be active and reviewed."""
        policy = self.tools.policy(org_id)
        limit = source["web_call_limit"] if source else policy["web_call_limit"]
        if choice is None:
            if source:
                return deepcopy(source)
            choice = ToolChoice()
        source = source or {}
        web = [capability for capability in WEB_FIELDS if capability in choice.web]
        added = set(web).difference(source.get("web", []))
        if added:
            connections = self.tools.connections(org_id)
            for capability in added:
                provider = policy[capability]
                if not provider or not connections.get(provider, {}).get("verified"):
                    raise ServiceError(409, "Connect and verify a web integration in Tools before adding it to a version.")
        kept = {(item["connector_id"], item["name"]): item for item in source.get("operations", [])}
        live = {item.id: item for item in self.connectors.catalog(org_id)} if choice.operations else {}

        def operation(item):
            frozen = kept.get((item.connector_id, item.name))
            connector = live.get(item.connector_id)
            current = connector.definitions.get(item.name) if connector else None
            if frozen and (not adopt or current in (None, frozen["definition"])):
                return frozen
            if connector is None:
                raise ServiceError(404, "Connection not found.")
            return self.reviewed(connector, item.name)

        # Re-saving retains the source's wording, including a missing override on older versions.
        keys = (["knowledge"] if choice.knowledge else []) + ["web." + key for key in web]
        retained = {"web." + key for key in source.get("web", [])}
        if source.get("knowledge"):
            retained.add("knowledge")
        instructions = {}
        for key in keys:
            settings = source if key in retained else policy
            if text := settings.get("instructions", {}).get(key):
                instructions[key] = text

        return VersionTools(
            instructions=instructions,
            knowledge=choice.knowledge,
            web=web,
            web_call_limit=choice.web_call_limit or limit,
            operations=[operation(item) for item in choice.operations],
        ).model_dump()

    @staticmethod
    def reviewed(item, name: str) -> dict:
        if name not in item.definitions or name not in item.enabled or name in item.changed:
            raise ServiceError(409, "Review and turn on this operation in Tools before adding it to a version.")
        if item.definitions[name].get("audience") == "draft":
            raise ServiceError(409, f"{item.name} works in workspace Draft chat only. It cannot be part of a version.")
        return {"connector_id": item.id, "connector_name": item.name, "kind": item.kind, "name": name,
                "definition": item.definitions[name], "instructions": item.instructions.get(name)}
