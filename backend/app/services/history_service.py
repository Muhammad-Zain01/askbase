from __future__ import annotations

from app.core.errors import ServiceError
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.evaluation import ManualCaseCreate
from app.schemas.history import ExchangePage, ExchangeResponse, PromoteInput
from app.services.evaluation_service import EvaluationService


class HistoryService:
    """What the owner sees of visitor history, and the one way it feeds evaluations: a person turns a visitor question
    into a draft question and writes its reference answer."""

    def __init__(self, exchanges: VisitorRepository, assistants: AssistantRepository, evaluations: EvaluationService):
        self.exchanges = exchanges
        self.assistants = assistants
        self.evaluations = evaluations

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
        return self.response(self.exchanges.get(org_id, exchange_id))

    def conversation(self, org_id: str, exchange_id: str) -> list[ExchangeResponse]:
        self.exchanges.purge(org_id, self.assistants.get(org_id)["history_retention_days"])
        return [self.response(item) for item in self.exchanges.conversation(org_id, exchange_id)]

    def promote(self, org_id: str, exchange_id: str, body: PromoteInput) -> ExchangeResponse:
        exchange = self.exchanges.get(org_id, exchange_id)
        if exchange["promoted_case_id"]:
            raise ServiceError(409, "This question is already in your evaluation questions.")
        case = self.evaluations.add_question(org_id, ManualCaseCreate(
            document_id=body.document_id, question=body.question, reference_answer=body.reference_answer,
            kind=body.kind, review_status="pending"))
        self.exchanges.set_promoted(org_id, exchange_id, case["id"])
        return self.get(org_id, exchange_id)
