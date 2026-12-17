import re

from app.agent_events.wire import Events
from app.core.errors import ServiceError
from app.core.visitor_presence import VisitorPresence
from app.core.visitor_updates import VisitorUpdates
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.vector_repository import Target, VectorRepository
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.assistant import PublicAssistant, VisitorAnswer, VisitorPresenceInput, VisitorQuestion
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
                 vectors: VectorRepository, rag: RagService, history: VisitorRepository, updates: VisitorUpdates,
                 presence: VisitorPresence):
        self.assistants = assistants
        self.organizations = organizations
        self.vectors = vectors
        self.rag = rag
        self.history = history
        self.updates = updates
        self.presence = presence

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

    def answer(self, org_id: str, body: VisitorQuestion, events=None, *,
               response_id: str | None = None, keyed: bool = False) -> VisitorAnswer:
        assistant, release = self.open(org_id)
        channel = "response_api" if keyed or events is None else "hosted"
        if events is None:
            visible = self.rag.tools.activity_visible(org_id, public=True)
            events = Events(lambda _: None, public=True, visible=visible)
        exchange_id, history = self.history.start(
            org_id, release, body.question, previous_exchange_id=body.previous_exchange_id,
            retention_days=assistant["history_retention_days"], response_id=response_id,
        )
        self.updates.publish(org_id)
        try:
            response = self.rag.chat(org_id, ChatRequest(question=body.question, history=history),
                                     Target.live(), release=release, events=events, channel=channel)
            if events:
                events.check()
            self.history.finish(org_id, exchange_id, response.answer, response.status,
                                [source_of(citation) for citation in response.citations])
        except BaseException:
            self.history.discard_pending(org_id, exchange_id)
            raise
        finally:
            self.updates.publish(org_id)
        self.history.purge(org_id, assistant["history_retention_days"])
        show_sources = assistant["show_sources"]
        answer = response.answer
        if not show_sources:
            for citation in response.citations:
                answer = re.sub(rf"[ \t]*\[{citation.id}\](?!\()", "", answer)
        return VisitorAnswer(id=exchange_id, answer=answer, status=response.status, activity=events.activity,
                             citations=response.citations if show_sources else [], release=release)

    def set_presence(self, org_id: str, exchange_id: str, body: VisitorPresenceInput) -> None:
        exchange = self.history.get(org_id, exchange_id)
        self.presence.update(org_id, exchange["conversation_id"], opened=body.opened, revision=body.revision)

    def rate(self, org_id: str, exchange_id: str, value: str) -> None:
        self.open(org_id)
        self.history.set_feedback(org_id, exchange_id, value)
        self.updates.publish(org_id)
