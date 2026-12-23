import logging
from contextlib import contextmanager
from threading import Event, Thread

from app.channels.adapter import ChannelAdapter, ReplyRefused, TypingAdapter
from app.core.errors import ServiceError, safe_error_message
from app.repositories.channel_repository import DeliveryRepository
from app.schemas.assistant import VisitorQuestion
from app.schemas.rag import Person
from app.services.background_jobs import BackgroundJobs
from app.services.channel_service import ChannelService
from app.services.visitor_service import VisitorService

logger = logging.getLogger(__name__)

NOT_CONFIGURED = "This channel is not available."
# Telegram shows typing for up to five seconds, so it is shown again before that ends.
TYPING_SECONDS = 4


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

    def execute(self, org_id, job_id):
        """Claims the delivery only while its channel exists and is on. One whose channel was switched off is failed
        quietly; one whose channel was removed is already gone with it."""
        delivery = self.repository.claim(org_id, job_id)
        if delivery is None:
            self.repository.fail_unavailable(org_id, job_id, NOT_CONFIGURED)
        else:
            self.process(delivery)

    @contextmanager
    def typing(self, adapter: ChannelAdapter, delivery: dict):
        """Shows that a reply is being written, on a channel that can. It is only a courtesy: a failure changes nothing,
        and it has ended before the reply is sent."""
        if not isinstance(adapter, TypingAdapter):
            yield
            return
        finished = Event()

        def show():
            while not finished.is_set():
                try:
                    adapter.typing(self.channels.credentials(delivery["org_id"], delivery["channel_id"]),
                                   delivery["thread_key"])
                except Exception as error:
                    logger.info("Typing could not be shown (%s)", type(error).__name__)
                finished.wait(TYPING_SECONDS)

        thread = Thread(target=show, name="channel-typing", daemon=True)
        thread.start()
        try:
            yield
        finally:
            finished.set()
            thread.join()

    def process(self, delivery: dict) -> None:
        org_id, delivery_id, channel_id = delivery["org_id"], delivery["id"], delivery["channel_id"]
        try:
            adapter = self.adapters.get(self.channels.kind_of(org_id, channel_id))
            if adapter is None:
                self.repository.fail(org_id, delivery_id, NOT_CONFIGURED)
                return
            previous = self.repository.previous_exchange(org_id, channel_id, delivery["thread_key"], delivery_id)
            reply = delivery["reply"]
            with self.typing(adapter, delivery):
                answer = self.visitors.answer(
                    org_id, channel_id, VisitorQuestion(question=delivery["question"], previous_exchange_id=previous),
                    sender=delivery["sender"],
                    # Only email says who wrote it. A row queued before names were kept has an address alone.
                    person=Person(email=reply["to"], name=reply.get("name")) if reply else None,
                )
            if not self.repository.sending(org_id, delivery_id, answer.id):
                return
            credentials = self.channels.credentials(org_id, channel_id)
            if not self.channels.is_enabled(org_id, channel_id):
                # Switched off or removed while the answer was written: it is not sent.
                self.repository.fail(org_id, delivery_id, NOT_CONFIGURED)
                return
            try:
                adapter.send(credentials, delivery["thread_key"], answer.answer, delivery["reply"])
            except ReplyRefused:
                raise
            except ServiceError as error:
                self.channels.record(org_id, channel_id, error.detail)
                raise
            self.channels.record(org_id, channel_id, None)
            self.repository.sent(org_id, delivery_id)
        except Exception as error:
            logger.warning("A channel delivery failed (%s)", type(error).__name__)
            self.repository.fail(org_id, delivery_id, safe_error_message(error))
