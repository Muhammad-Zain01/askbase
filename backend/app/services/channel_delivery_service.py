import logging
from contextlib import contextmanager
from threading import Event, Thread

from app.channels.adapter import ChannelAdapter, ReplyRefused, TypingAdapter
from app.core.errors import ServiceError, safe_error_message
from app.repositories.base import utc_now
from app.repositories.checkpoint_repository import CheckpointRepository
from app.repositories.channel_repository import DeliveryBusy, DeliveryRepository
from app.schemas.assistant import VisitorQuestion
from app.schemas.rag import Person
from app.services.background_jobs import BackgroundJobs
from app.services.channel_service import ChannelService
from app.services.visitor_service import VisitorService

logger = logging.getLogger(__name__)

NOT_CONFIGURED = "This channel is not available."


class ChannelDeliveryService(BackgroundJobs):
    """The worker side of push channels: claims a received message, answers it through `VisitorService.answer` (the same
    path as every visitor answer) and sends the reply. One worker claims it at a time. An answer cut off by a crash is
    tried once more, and a reply whose outcome is unknown is failed rather than sent again."""

    def __init__(self, repository: DeliveryRepository, publish, channels: ChannelService, visitors: VisitorService,
                 adapters: dict[str, ChannelAdapter], checkpoints: CheckpointRepository,
                 share: int):
        super().__init__(repository, publish, "channels")
        self.channels = channels
        self.visitors = visitors
        self.adapters = adapters
        self.checkpoints = checkpoints
        # How many answers one organization may have running, so others and ingestion always have room.
        self.share = share
        # Whatever is still being answered or sent from before this moment was left by a worker that died.
        self.started_at = utc_now()

    def recover(self, org_id):
        self.repository.recover(org_id, self.started_at)
        self.dispatch_queued(org_id)

    def execute(self, org_id, job_id):
        """Answers this message, and first any older one still waiting in its conversation, so they are answered in order.
        Raises `DeliveryBusy` when it must wait. A message whose channel was switched off is failed quietly; one whose
        channel was removed is already gone with it."""
        self.repository.expire(org_id)
        while (delivery := self.repository.claim(org_id, job_id, self.share)) is not None:
            self.process(delivery)
            # Settled either way, so nobody continues this answer. A crash skips this and `purge` cleans up.
            self.checkpoints.delete(org_id, delivery["id"])
            if delivery["id"] == job_id:
                return
            if self.stop_event.is_set():
                raise DeliveryBusy
        self.repository.fail_unavailable(org_id, job_id, NOT_CONFIGURED)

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
                                   delivery["thread_key"], delivery["reply"])
                except Exception as error:
                    logger.info("Typing could not be shown (%s)", type(error).__name__)
                finished.wait(adapter.typing_seconds)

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
            channel = self.channels.channel(org_id, channel_id)
            adapter = self.adapters.get(channel["kind"])
            if adapter is None:
                self.repository.fail(org_id, delivery_id, NOT_CONFIGURED)
                return
            if delivery["attempts"] == 1:
                # Once per message: a restart that answers it again is not a second one.
                self.channels.count_answer(channel, delivery["sender"])
            previous = self.repository.previous_exchange(org_id, channel_id, delivery["thread_key"], delivery_id)
            reply = delivery["reply"]
            with self.typing(adapter, delivery):
                answer = self.visitors.answer(
                    org_id, channel_id, VisitorQuestion(question=delivery["question"], previous_exchange_id=previous),
                    sender=delivery["sender"],
                    # Only email says who wrote it. A row queued before names were kept has an address alone.
                    person=Person(email=reply["to"], name=reply.get("name")) if reply and channel["kind"] == "gmail" else None,
                    delivery_id=delivery_id,
                )
            if not self.repository.sending(org_id, delivery_id, answer.id):
                return
            credentials = self.channels.credentials(org_id, channel_id)
            if not self.channels.is_enabled(org_id, channel_id):
                # Switched off or removed while the answer was written: it is not sent.
                self.repository.fail(org_id, delivery_id, NOT_CONFIGURED)
                return
            try:
                message_ids = adapter.send(credentials, delivery["thread_key"], answer.answer, delivery["reply"])
            except ReplyRefused:
                raise
            except ServiceError as error:
                self.channels.record(org_id, channel_id, error.detail)
                raise
            self.channels.record(org_id, channel_id, None)
            self.repository.sent(org_id, delivery_id, message_ids or ())
        except Exception as error:
            logger.warning("A channel delivery failed (%s)", type(error).__name__)
            self.repository.fail(org_id, delivery_id, safe_error_message(error))
