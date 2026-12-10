import re

from app.core.errors import ServiceError
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.vector_repository import Target, VectorRepository
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.assistant import PublicAssistant, VisitorAnswer, VisitorQuestion
from app.schemas.rag import ChatRequest, Citation
from app.services.rag_service import RagService

UNAVAILABLE = "This assistant is not available."


def source_of(citation: Citation) -> dict:
    """What history keeps of a citation: where it points, not the passage text."""
    return citation.model_dump(include={"document_id", "filename", "source_title", "source_url", "page", "chunk"})


class VisitorService:
    """Answers visitors. It reads only the live release of a published assistant and nothing else: the target is
    fixed here, so no visitor request can name a draft or an older release. Each answer is kept in the visitor history
    for the organization's retention period."""

    def __init__(self, assistants: AssistantRepository, organizations: OrganizationRepository,
                 vectors: VectorRepository, rag: RagService, history: VisitorRepository):
        self.assistants = assistants
        self.organizations = organizations
        self.vectors = vectors
        self.rag = rag
        self.history = history

    def open(self, org_id: str) -> tuple[dict, int]:
        """The assistant and the live release number, or an error while the assistant is off or nothing is live."""
        try:
            assistant = self.assistants.get(org_id)
        except ServiceError:
            raise ServiceError(404, UNAVAILABLE)  # An unknown organization looks the same as an assistant that is off.
        number = self.vectors.live_number(org_id) if assistant["published"] else None
        if number is None:
            raise ServiceError(404, UNAVAILABLE)
        return assistant, number

    def about(self, org_id: str) -> PublicAssistant:
        assistant, _ = self.open(org_id)
        return PublicAssistant(name=self.organizations.get(org_id)["name"], show_sources=assistant["show_sources"])

    def answer(self, org_id: str, body: VisitorQuestion) -> VisitorAnswer:
        assistant, release = self.open(org_id)
        response = self.rag.chat(org_id, ChatRequest(question=body.question, history=body.history), Target.live())
        exchange = self.history.record(org_id, release, body.question, response.answer, response.status,
                                       [source_of(citation) for citation in response.citations],
                                       previous_exchange_id=body.previous_exchange_id)
        self.history.purge(org_id, assistant["history_retention_days"])
        show_sources = assistant["show_sources"]
        answer = response.answer if show_sources else re.sub(r"[ \t]*\[\d+\](?![\[(])", "", response.answer)
        return VisitorAnswer(id=exchange["id"], answer=answer, status=response.status,
                             citations=response.citations if show_sources else [], release=release)

    def rate(self, org_id: str, exchange_id: str, value: str) -> None:
        self.open(org_id)
        self.history.set_feedback(org_id, exchange_id, value)
