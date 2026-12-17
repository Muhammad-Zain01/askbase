import re

from app.agent_events.wire import Events
from app.core.errors import ServiceError
from app.core.visitor_presence import VisitorPresence
from app.core.visitor_updates import VisitorUpdates
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.vector_repository import Target
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.assistant import PublicAssistant, VisitorAnswer, VisitorPresenceInput, VisitorQuestion
from app.schemas.rag import ChatRequest, Citation
from app.services.channel_service import ChannelService
from app.services.rag_service import RagService

UNAVAILABLE = "This assistant is not available."
# What usage calls each door; a push channel is named after its kind.
USAGE_CHANNELS = {"web": "hosted", "api": "response_api"}


def source_of(citation: Citation) -> dict:
    """What history keeps of a citation: where it points, not the passage text."""
    return citation.model_dump(include={"document_id", "filename", "source_title", "source_url", "page", "chunk"})


class VisitorService:
    """Answers visitors. It reads only the release an enabled channel serves, and nothing else: the target is
    fixed here, so no visitor request can name a draft or an older release. Each answer is kept in the visitor history
    for the organization's retention period."""

    def __init__(self, assistants: AssistantRepository, channels: ChannelService, organizations: OrganizationRepository,
                 rag: RagService, history: VisitorRepository, updates: VisitorUpdates,
                 presence: VisitorPresence):
        self.assistants = assistants
        self.channels = channels
        self.organizations = organizations
        self.rag = rag
        self.history = history
        self.updates = updates
        self.presence = presence

    def open(self, org_id: str, kind: str) -> tuple[dict, int]:
        """The assistant and the release number this channel serves, or an error while it is off or nothing is published."""
        try:
            assistant = self.assistants.get(org_id)
            enabled = self.channels.is_enabled(org_id, kind)
        except ServiceError:
            raise ServiceError(404, UNAVAILABLE)  # An unknown organization looks the same as a channel that is off.
        number = self.channels.resolve_release(org_id, kind) if enabled else None
        if number is None:
            raise ServiceError(404, UNAVAILABLE)
        return assistant, number

    def about(self, org_id: str) -> PublicAssistant:
        assistant, _ = self.open(org_id, "web")
        return PublicAssistant(name=self.organizations.get(org_id)["name"], show_sources=assistant["show_sources"])

    def answer(self, org_id: str, body: VisitorQuestion, events=None, *,
               response_id: str | None = None, keyed: bool = False, channel: str | None = None,
               sender: str | None = None) -> VisitorAnswer:
        """Answers one question for the channel it came through: web, api, or a push channel such as slack."""
        door = channel or ("api" if keyed or events is None else "web")
        assistant, release = self.open(org_id, door)
        usage_channel = USAGE_CHANNELS.get(door, door)
        if events is None:
            visible = self.rag.tools.activity_visible(org_id, public=True)
            events = Events(lambda _: None, public=True, visible=visible)
        exchange_id, history = self.history.start(
            org_id, release, body.question, previous_exchange_id=body.previous_exchange_id,
            retention_days=assistant["history_retention_days"], response_id=response_id,
            channel=door, sender=sender,
        )
        self.updates.publish(org_id)
        try:
            response = self.rag.chat(org_id, ChatRequest(question=body.question, history=history),
                                     Target.of_release(release), events=events, channel=usage_channel)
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

    def rate(self, org_id: str, exchange_id: str, value: str, kind: str) -> None:
        self.open(org_id, kind)
        self.history.set_feedback(org_id, exchange_id, value)
        self.updates.publish(org_id)
