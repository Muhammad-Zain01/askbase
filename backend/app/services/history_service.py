from __future__ import annotations

from app.core.errors import ServiceError
from app.core.visitor_presence import VisitorPresence
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.vector_repository import Target, VectorRepository
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.evaluation import ManualCaseCreate
from app.schemas.history import (
    ConversationPage, ConversationResponse, ConversationStatus, ConversationSummary, ExchangePage, ExchangePassage,
    ExchangeResponse, PromoteInput,
)
from app.services.evaluation_service import EvaluationService


def conversation_status(*, present: bool, pending: bool) -> ConversationStatus:
    return "live" if present or pending else "ended"


class HistoryService:
    """What the owner sees of visitor history, and the one way it feeds evaluations: a person turns a visitor question
    into a draft question and writes its reference answer."""

    def __init__(self, exchanges: VisitorRepository, assistants: AssistantRepository, evaluations: EvaluationService,
                 presence: VisitorPresence, vectors: VectorRepository):
        self.exchanges = exchanges
        self.assistants = assistants
        self.evaluations = evaluations
        self.presence = presence
        self.vectors = vectors

    @staticmethod
    def response(item: dict) -> ExchangeResponse:
        return ExchangeResponse(**item, unanswered=item["status"] == "no_answer")

    def list(self, org_id: str, *, status, feedback, release, limit: int, offset: int) -> ExchangePage:
        # Old rows are removed here too, so a short retention applies even while no visitor is asking.
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        items, total = self.exchanges.search(org_id, status=status, feedback=feedback, release=release,
                                           limit=limit, offset=offset)
        return ExchangePage(items=[self.response(item) for item in items], total=total,
                            releases=self.exchanges.releases(org_id))

    def get(self, org_id: str, exchange_id: str) -> ExchangeResponse:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        return self.response(self.exchanges.get(org_id, exchange_id))

    def source_passage(self, org_id: str, exchange_id: str, source_index: int) -> ExchangePassage:
        exchange = self.get(org_id, exchange_id)
        if not 0 <= source_index < len(exchange.sources):
            raise ServiceError(404, "Source not found for this exchange.")
        source = exchange.sources[source_index]
        text = self.vectors.passage_text(
            org_id, Target.of_release(exchange.release), document_id=source.document_id, filename=source.filename,
            page=source.page, chunk=source.chunk, source_url=source.source_url,
        )
        if text is None:
            raise ServiceError(404, "The original passage is no longer available from this exchange’s release.")
        return ExchangePassage(text=text)

    def conversations(self, org_id: str, *, limit: int, offset: int) -> ConversationPage:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        items, total = self.exchanges.conversations(org_id, limit=limit, offset=offset)
        active = self.presence.active(org_id, [item["id"] for item in items])
        return ConversationPage(items=[
            ConversationSummary(**item, status=conversation_status(present=item["id"] in active,
                                                                   pending=item["pending_count"] > 0))
            for item in items
        ], total=total)

    def conversation(self, org_id: str, conversation_id: str) -> ConversationResponse:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        items = self.exchanges.conversation(org_id, conversation_id)
        if not items:
            raise ServiceError(404, "Visitor conversation not found.")
        active = self.presence.active(org_id, [conversation_id])
        status = conversation_status(present=conversation_id in active,
                                     pending=any(item["status"] == "pending" for item in items))
        return ConversationResponse(status=status, exchanges=[self.response(item) for item in items])

    def promote(self, org_id: str, exchange_id: str, body: PromoteInput) -> ExchangeResponse:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        exchange = self.exchanges.get(org_id, exchange_id)
        if exchange["status"] == "pending":
            raise ServiceError(409, "Wait for the answer before promoting this question.")
        if exchange["promoted_case_id"]:
            raise ServiceError(409, "This question is already in your evaluation questions.")
        self.evaluations.add_question(org_id, ManualCaseCreate(
            document_id=body.document_id, question=body.question, reference_answer=body.reference_answer,
            kind=body.kind, review_status="pending"), exchange_id=exchange_id)
        return self.get(org_id, exchange_id)
