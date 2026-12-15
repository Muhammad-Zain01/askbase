"""A local, opt-in Python tool. No external account or network required."""

from datetime import date

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.rag import Citation
from app.tools.runtime import Operation, ToolGroup


class Dates(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    start: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")

    @field_validator("start", "end")
    @classmethod
    def valid_date(cls, value):
        date.fromisoformat(value)
        return value


def date_group(turn, service, question):
    async def calculate(args):
        days = (date.fromisoformat(args.end) - date.fromisoformat(args.start)).days
        text = f"{args.end} minus {args.start} is {days} calendar days."
        return [
            Citation(
                id=1,
                kind="tool",
                filename="Date difference",
                text=text,
                page=None,
                chunk=1,
                point_id=f"{args.start}/{args.end}",
                chunk_size=len(text),
                chunk_overlap=0,
                score=None,
            )
        ]

    return ToolGroup(
        [
            Operation(
                operation_id="dates.difference",
                name="date_difference",
                label="Date difference",
                description="Calculate the number of days between two dates in YYYY-MM-DD format.",
                schema=Dates,
                kind="tool",
                connection_id="local",
                provider="Python",
                check_access=lambda: service.check_member(turn),
                execute=calculate,
                identity=lambda args: (args.start, args.end),
            )
        ]
    )
