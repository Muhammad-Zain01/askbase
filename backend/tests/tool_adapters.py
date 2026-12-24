"""Test-only tool adapters. They are never registered in the application: tests patch them into
`registry.DRAFT_GROUPS`, so production keeps no Python tools. `TicketAdapter` is bound to one organization and
records its calls; `day_tool` is deterministic and organization independent, for journeys that span organizations
and server processes."""

from datetime import date
from unittest.mock import patch

from app.core.errors import ServiceError
from app.repositories.base import utc_now
from app.schemas.rag import Citation
from app.tools import registry
from app.tools.runtime import Operation, ToolGroup
from pydantic import BaseModel, ConfigDict, Field, field_validator


class Ticket(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    ticket: int = Field(gt=0)


class TicketAdapter:
    """Test-only registration. No production tools, model or agent code knows about tickets."""

    def __init__(self, org_id):
        self.enabled = {org_id}
        self.calls = []
        self.error = None

    def group(self, turn, service, question):
        if turn.org_id not in self.enabled:
            return ToolGroup([])

        def check_access():
            if turn.org_id not in self.enabled:
                raise ServiceError(409, "Ticket access was revoked.")

        async def lookup(args):
            self.calls.append((turn.org_id, turn.user_id, args.ticket))
            if self.error:
                raise self.error
            return [
                Citation(
                    id=42,
                    kind="tool",
                    point_id=str(args.ticket),
                    filename=f"Ticket {args.ticket}",
                    text="Open",
                    page=None,
                    chunk=1,
                    chunk_size=4,
                    chunk_overlap=0,
                    score=None,
                    fetched_at=utc_now(),
                )
            ]

        return ToolGroup(
            [
                Operation(
                    operation_id="support.ticket",
                    name="lookup_ticket",
                    schema=Ticket,
                    label="Look up ticket",
                    description="Read a support ticket's current status.",
                    kind="tool",
                    provider="Support",
                    connection_id="support",
                    budgets=("tickets",),
                    check_access=check_access,
                    identity=lambda args: str(args.ticket),
                    execute=lookup,
                )
            ],
            limits={"tickets": 2},
        )


class Days(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    start: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")

    @field_validator("start", "end")
    @classmethod
    def valid_date(cls, value):
        date.fromisoformat(value)
        return value


def day_group(turn, service, question):
    async def calculate(args):
        days = (date.fromisoformat(args.end) - date.fromisoformat(args.start)).days
        text = f"{args.end} minus {args.start} is {days} calendar days."
        return [Citation(id=1, kind="tool", filename="Day count", text=text, page=None, chunk=1,
                         point_id=f"{args.start}/{args.end}", chunk_size=len(text), chunk_overlap=0, score=None)]

    return ToolGroup([Operation(
        operation_id="test.days", name="day_count", label="Day count",
        description="Calculate the number of days between two dates in YYYY-MM-DD format.",
        schema=Days, kind="tool", connection_id="local", provider="Python",
        check_access=lambda: service.check_member(turn), execute=calculate,
        identity=lambda args: (args.start, args.end),
    )])


def day_tool():
    return patch.object(registry, "DRAFT_GROUPS", (*registry.DRAFT_GROUPS, day_group))


class Step(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    step: str


class GuidedAdapter:
    """A tool with several steps: `guide` returns text that helps the model, and `fetch` returns a source."""

    text = "Use fetch with step=ready."

    def group(self, turn, service, question):
        async def guide(args):
            return self.text

        async def fetch(args):
            return [Citation(id=1, kind="tool", filename="Guided", text="Ready " + args.step, page=None, chunk=1, point_id=args.step,
                             chunk_size=5, chunk_overlap=0, score=None)]

        def operation(name, execute, **extra):
            return Operation(operation_id="test." + name, switch="test.guided", name=name, label=name, description=name + " a step.",
                             schema=Step, kind="tool", connection_id="local", provider="Python", execute=execute,
                             check_access=lambda: service.check_member(turn), identity=lambda args: args.step, **extra)

        return ToolGroup([operation("guide", guide, guidance=True), operation("fetch", fetch)], max_calls=6, outside=True,
                         instructions="Guide first, then fetch.")
