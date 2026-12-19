"""What a new version freezes as its tools. Chosen once, when the version is made, and never changed afterwards."""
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

    def freeze(self, org_id: str, choice: ToolChoice | None, source: dict | None = None) -> dict:
        """Validated like the Tools page. Without a choice a new version reads the knowledge only and a version saved
        from another keeps that version's tools. A chosen capability the source had is kept, and so is a chosen
        operation that is unchanged or gone from Tools. A changed operation is frozen as it is now, and like anything
        new it must be active and reviewed."""
        policy = self.tools.policy(org_id)
        limit = source["web_call_limit"] if source else policy["web_call_limit"]
        if choice is None:
            if any(o["kind"] == "supabase" and o["definition"]["effect"] == "write"
                   for o in (source or {}).get("operations", [])):
                raise ServiceError(409, "Choose the tools again before saving a version with Supabase writes.")
            return deepcopy(source) if source else VersionTools(web_call_limit=limit).model_dump()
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
            if connector and connector.kind == "supabase" or frozen and frozen["kind"] == "supabase":
                if (not connector or not current or item.review != current["review"]
                        or connector.gateway["suspended"] or item.name in connector.gateway.get("stale", [])
                        or item.name in connector.gateway.get("held", []) or item.name in connector.changed):
                    raise ServiceError(409, "Review the current Supabase operation before publishing.")
                if current["effect"] == "write":
                    return self.reviewed(connector, item.name)
            if frozen and current in (None, frozen["definition"]):
                return frozen
            if connector is None:
                raise ServiceError(404, "Connection not found.")
            return self.reviewed(connector, item.name)

        return VersionTools(
            knowledge=choice.knowledge,
            web=web,
            web_call_limit=choice.web_call_limit or limit,
            operations=[operation(item) for item in choice.operations],
        ).model_dump()

    @staticmethod
    def reviewed(item, name: str) -> dict:
        if name not in item.definitions or name not in item.enabled or name in item.changed:
            raise ServiceError(409, "Review and turn on this operation in Tools before adding it to a version.")
        return {"connector_id": item.id, "connector_name": item.name, "kind": item.kind, "name": name,
                "definition": item.definitions[name]}
