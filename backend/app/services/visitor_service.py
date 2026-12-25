import re

from app.agent_events.wire import Events
from app.core.errors import TURN_SECONDS, ServiceError
from app.core.visitor_presence import VisitorPresence
from app.core.visitor_updates import VisitorUpdates
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.organization_repository import OrganizationRepository
from app.core.target import Target
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.assistant import PublicAssistant, VisitorAnswer, VisitorPresenceInput, VisitorQuestion
from app.schemas.rag import ChatRequest, Citation, Person
from app.services.channel_service import ChannelService
from app.services.agent_service import AgentService
from app.tools.prompts import CALL_OPENING, CONTACT_LINE

UNAVAILABLE = "This assistant is not available."


class NotServing(ServiceError):
    """The channel is off, gone or has no version. A phone call says so; every other door answers 404."""

    def __init__(self):
        super().__init__(404, UNAVAILABLE)


# What usage calls each kind of door; a push channel is named after its kind. Never the channel's own name.
USAGE_CHANNELS = {"web": "hosted", "api": "response_api"}


def opening_line(channel: dict) -> str:
    """The channel's instructions, with what a phone call opened with and how to reach a person from WhatsApp. Both come
    from our own settings: what a request says was said earlier is never trusted."""
    greeting = channel["config"].get("greeting") if channel["kind"] == "vapi" else ""
    contact = channel["config"].get("contact") if channel["kind"] == "whatsapp" else ""
    return "\n\n".join(filter(None, [channel["instructions"], greeting and CALL_OPENING.format(greeting=greeting),
                                     contact and CONTACT_LINE.format(contact=contact)]))


def source_of(citation: Citation, step: int | None) -> dict:
    """What history keeps of a citation: where it points and the tool call that found it, not the passage text."""
    kept = {"kind", "document_id", "filename", "source_title", "source_url", "page", "chunk"}
    return {**citation.model_dump(include=kept), "step": step}


class VisitorService:
    """Answers visitors. It reads only the version an enabled channel serves, and nothing else: the target is
    fixed here, so no visitor request can name a draft or an older version. Each answer is kept in the visitor history
    for the organization's retention period."""

    def __init__(self, assistants: AssistantRepository, channels: ChannelService, organizations: OrganizationRepository,
                 agent: AgentService, history: VisitorRepository, updates: VisitorUpdates,
                 presence: VisitorPresence):
        self.assistants = assistants
        self.channels = channels
        self.organizations = organizations
        self.agent = agent
        self.history = history
        self.updates = updates
        self.presence = presence

    def open(self, org_id: str, channel_id: str) -> tuple[dict, int, dict]:
        """The assistant, the version number and the channel, while the channel is on and a version exists. Anything
        else, including another organization's channel, looks the same: not available."""
        try:
            assistant = self.assistants.get(org_id)
            channel = self.channels.channel(org_id, channel_id)
        except ServiceError:
            raise NotServing from None
        number = self.channels.resolve_version(org_id, channel_id) if channel["enabled"] else None
        if number is None:
            raise NotServing
        return assistant, number, channel

    def about(self, org_id: str, channel_id: str) -> PublicAssistant:
        assistant, _, channel = self.open(org_id, channel_id)
        config = channel["config"]
        name = config.get("title") or config.get("header_title") or self.organizations.get(org_id)["name"]
        appearance = config.get("appearance")
        if appearance and appearance["header"] == "hidden":
            appearance = {**appearance, "links": []}
        return PublicAssistant(name=name, show_sources=assistant["show_sources"],
                               appearance=appearance, welcome=config.get("welcome"), autofocus=config.get("autofocus"))

    def answer(self, org_id: str, channel_id: str, body: VisitorQuestion, events=None, *,
               response_id: str | None = None, sender: str | None = None, key_id: str | None = None,
               person: Person | None = None, delivery_id: str | None = None,
               thread: str | None = None, seconds: float = TURN_SECONDS) -> VisitorAnswer:
        """Answers one question through a channel: Web chat, Widget, the API, or a push channel. `delivery_id` names the
        message a push channel received. A second attempt at it replaces what the first one saved.
        `thread` is the phone call the question belongs to: it continues from that call's newest answer."""
        assistant, version, channel = self.open(org_id, channel_id)
        kind = channel["kind"]
        if events is None:
            visible = self.agent.tools.activity_visible(org_id, public=True)
            events = Events(lambda _: None, public=True, visible=visible)
        previous = body.previous_exchange_id
        if thread:
            previous = self.history.latest_in_thread(org_id, channel_id, thread, assistant["history_retention_days"])
        exchange_id, conversation_id, history = self.history.start(
            org_id, version, body.question, previous_exchange_id=previous,
            retention_days=assistant["history_retention_days"], response_id=response_id, delivery_id=delivery_id,
            channel_kind=kind, channel_id=channel_id, sender=sender, key_id=key_id, thread=thread,
        )
        self.updates.publish(org_id)
        try:
            response = self.agent.chat(org_id, ChatRequest(question=body.question, history=history),
                                     Target.of_version(version), events=events,
                                     channel=USAGE_CHANNELS.get(kind, kind), channel_id=channel_id,
                                     instructions=opening_line(channel), person=person, seconds=seconds,
                                     delivery_id=delivery_id, conversation_id=conversation_id,
                                     show_sources=assistant["show_sources"])
            if events:
                events.check()
            self.history.finish(org_id, exchange_id, response.answer, response.status,
                                [source_of(citation, events.found_in.get(citation.id)) for citation in response.citations],
                                events.steps)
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
                             citations=response.citations if show_sources else [], version=version, form=response.form)

    def owned(self, org_id: str, channel_id: str, exchange_id: str) -> dict:
        """The exchange, only if it was answered through this channel."""
        exchange = self.history.get(org_id, exchange_id)
        if exchange["channel_id"] != channel_id:
            raise ServiceError(404, "Visitor question not found.")
        return exchange

    def set_presence(self, org_id: str, channel_id: str, exchange_id: str, body: VisitorPresenceInput) -> None:
        if body.opened:
            self.open(org_id, channel_id)
        exchange = self.owned(org_id, channel_id, exchange_id)
        self.presence.update(org_id, exchange["conversation_id"], opened=body.opened, revision=body.revision)

    def rate(self, org_id: str, channel_id: str, exchange_id: str, value: str) -> None:
        self.open(org_id, channel_id)
        self.owned(org_id, channel_id, exchange_id)
        self.history.set_feedback(org_id, exchange_id, value)
        self.updates.publish(org_id)
