from __future__ import annotations

import re

from app.core.errors import ServiceError
from app.core.visitor_presence import VisitorPresence
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.vector_repository import VectorRepository
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.evaluation import MAX_ANSWER, NewQuestion
from app.schemas.history import (
    ConversationPage, ConversationResponse, ConversationStatus, ConversationSummary, ExchangePage, ExchangePassage,
    ExchangeResponse, PromoteInput, ServiceReply, StepResponse,
)
from app.services.evaluation_service import EvaluationService
from app.services.tool_service import ToolService
from app.services.version_service import VersionService


# A source mark such as [1], but not a year such as [2024] or a Markdown link.
MARKER = re.compile(r"[ \t]*\[\d{1,3}\](?!\()")


def used_other_tools(exchange: dict) -> bool:
    """Whether anything but the knowledge was behind an answer."""
    return (any(step["name"] != "retrieve_knowledge" for step in exchange["steps"])
            or any(source.get("kind", "indexed") != "indexed" for source in exchange["sources"]))


def test_question(exchange: dict, body: PromoteInput) -> NewQuestion:
    """The evaluation question a person makes of an exchange, with the assistant's own answer as good or as bad."""
    answer = MARKER.sub("", exchange["answer"]).strip()
    if len(answer) > MAX_ANSWER:
        raise ServiceError(422, "This answer is too long to use as a test.")
    if not body.was_good:
        return NewQuestion(**body.model_dump(exclude={"was_good"}), bad_answer=answer or None)
    if exchange["status"] == "no_answer":
        return NewQuestion(question=body.question, expects="not_covered")
    return NewQuestion(question=body.question, good_answer=answer)


def conversation_status(*, present: bool, pending: bool) -> ConversationStatus:
    return "live" if present or pending else "ended"


class HistoryService:
    """What the owner sees of visitor history, and the one way it feeds evaluations: a person turns a visitor question
    into a pending evaluation question."""

    def __init__(self, exchanges: VisitorRepository, assistants: AssistantRepository, evaluations: EvaluationService,
                 presence: VisitorPresence, vectors: VectorRepository, versions: VersionService, tools: ToolService):
        self.exchanges = exchanges
        self.assistants = assistants
        self.evaluations = evaluations
        self.presence = presence
        self.vectors = vectors
        self.versions = versions
        self.tools = tools

    def responses(self, org_id: str, items: list[dict], admin: bool) -> list[ExchangeResponse]:
        """Tool calls follow the same Activity setting as workspace chat. Sources stay either way. Why a reply did not
        arrive can be about the account, so it is for the people who manage channels."""
        visible = self.tools.activity_visible(org_id)
        hidden = {**({} if visible else {"steps": []}), **({} if admin else {"delivery_reason": None})}
        return [ExchangeResponse(**{**item, **hidden}, unanswered=item["status"] == "no_answer",
                                 used_other_tools=used_other_tools(item), follow_up=item["previous_exchange_id"] is not None)
                for item in items]

    def list(self, org_id: str, *, status, feedback, version, limit: int, offset: int, admin: bool = False) -> ExchangePage:
        # Old rows are removed here too, so a short retention applies even while no visitor is asking.
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        items, total = self.exchanges.search(org_id, status=status, feedback=feedback, version=version,
                                           limit=limit, offset=offset)
        return ExchangePage(items=self.responses(org_id, items, admin), total=total,
                            versions=self.exchanges.versions(org_id))

    def get(self, org_id: str, exchange_id: str, *, admin: bool = False) -> ExchangeResponse:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        return self.responses(org_id, [self.exchanges.get(org_id, exchange_id)], admin)[0]

    def step_response(self, org_id: str, exchange_id: str, index: int, *, admin: bool) -> StepResponse:
        """A service's own reply is unfiltered, so only the people who manage tools may read it."""
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        steps = self.exchanges.get(org_id, exchange_id)["steps"] if self.tools.activity_visible(org_id) else []
        if not 0 <= index < len(steps):
            raise ServiceError(404, "Tool call not found for this exchange.")
        reply = steps[index].get("reply")
        if reply:
            withheld = "role" if not admin else "credential" if reply["text"] is None else None
            reply = ServiceReply(status=reply["status"], text=None if withheld else reply["text"], withheld=withheld)
        return StepResponse(response=steps[index].get("response"), reply=reply)

    def source_passage(self, org_id: str, exchange_id: str, source_index: int) -> ExchangePassage:
        exchange = self.get(org_id, exchange_id)
        if not 0 <= source_index < len(exchange.sources):
            raise ServiceError(404, "Source not found for this exchange.")
        source = exchange.sources[source_index]
        if source.kind != "indexed":
            raise ServiceError(404, "This source has no indexed passage.")
        # Retention can remove a version while its exchanges are still visible.
        with self.vectors.version_lock(org_id).reader(blocking=True):
            snapshot = self.versions.snapshot_of_version(org_id, exchange.version)
            text = None if snapshot is None else self.vectors.passage_text(
                org_id, snapshot, document_id=source.document_id, filename=source.filename,
                page=source.page, chunk=source.chunk, source_url=source.source_url,
            )
        if text is None:
            raise ServiceError(404, "The original passage is no longer available from this exchange’s version.")
        return ExchangePassage(text=text)

    def conversations(self, org_id: str, *, channel_id: str | None, feedback: str | None, limit: int, offset: int) -> ConversationPage:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        items, total = self.exchanges.conversations(org_id, channel_id=channel_id, unhelpful=feedback == "down", limit=limit, offset=offset)
        active = self.presence.active(org_id, [item["id"] for item in items])
        return ConversationPage(items=[
            ConversationSummary(**item, status=conversation_status(present=item["id"] in active,
                                                                   pending=item["pending_count"] > 0))
            for item in items
        ], total=total)

    def conversation(self, org_id: str, conversation_id: str, *, admin: bool = False) -> ConversationResponse:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        items = self.exchanges.conversation(org_id, conversation_id)
        if not items:
            raise ServiceError(404, "Visitor conversation not found.")
        active = self.presence.active(org_id, [conversation_id])
        status = conversation_status(present=conversation_id in active,
                                     pending=any(item["status"] == "pending" for item in items))
        return ConversationResponse(status=status, exchanges=self.responses(org_id, items, admin))

    def promote(self, org_id: str, exchange_id: str, body: PromoteInput, *, admin: bool = False) -> ExchangeResponse:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        exchange = self.exchanges.get(org_id, exchange_id)
        if exchange["status"] == "pending":
            raise ServiceError(409, "Wait for the answer before promoting this question.")
        if exchange["evaluation_question_id"]:
            raise ServiceError(409, "This question is already in your evaluation questions.")
        self.evaluations.add_question(org_id, test_question(exchange, body), "conversation", exchange_id=exchange_id)
        return self.get(org_id, exchange_id, admin=admin)
