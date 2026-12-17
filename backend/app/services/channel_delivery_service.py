import logging

from app.channels.adapter import ChannelAdapter
from app.core.errors import ServiceError, safe_error_message
from app.repositories.channel_repository import DeliveryRepository
from app.schemas.assistant import VisitorQuestion
from app.services.background_jobs import BackgroundJobs
from app.services.channel_service import ChannelService
from app.services.visitor_service import VisitorService

logger = logging.getLogger(__name__)

NOT_CONFIGURED = "This channel is not available."


class ChannelDeliveryService(BackgroundJobs):
    """The worker side of push channels: claims a received message, answers it through `VisitorService.answer` (the same
    path as every visitor answer) and sends the reply. A delivery is claimed once, so it is answered once, and a reply
    whose outcome is unknown is failed rather than sent again."""

    def __init__(self, repository: DeliveryRepository, publish, channels: ChannelService, visitors: VisitorService,
                 adapters: dict[str, ChannelAdapter]):
        super().__init__(repository, publish, "channels")
        self.channels = channels
        self.visitors = visitors
        self.adapters = adapters

    def process(self, delivery: dict) -> None:
        org_id, delivery_id, kind = delivery["org_id"], delivery["id"], delivery["channel_kind"]
        try:
            adapter = self.adapters.get(kind)
            if adapter is None:
                self.repository.fail(org_id, delivery_id, NOT_CONFIGURED)
                return
            credentials = self.channels.credentials(org_id, kind)
            previous = self.repository.previous_exchange(org_id, kind, delivery["thread_key"], delivery_id)
            answer = self.visitors.answer(
                org_id, VisitorQuestion(question=delivery["question"], previous_exchange_id=previous),
                channel=kind, sender=delivery["sender"],
            )
            if not self.repository.sending(org_id, delivery_id, answer.id):
                return
            try:
                adapter.send(credentials, delivery["thread_key"], answer.answer)
            except ServiceError as error:
                self.channels.record(org_id, kind, error.detail)
                raise
            self.channels.record(org_id, kind, None)
            self.repository.sent(org_id, delivery_id)
        except Exception as error:
            logger.warning("A %s delivery failed (%s)", kind, type(error).__name__)
            self.repository.fail(org_id, delivery_id, safe_error_message(error))
