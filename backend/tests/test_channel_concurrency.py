"""Several people are answered at the same time, while each conversation stays in order. The database decides whose turn it is."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from unittest.mock import patch

from app.repositories.channel_repository import DeliveryBusy
from app.services.visitor_service import VisitorService
from channel_fixture import inbound, restart_worker
from test_channels import DeliveryCase


class ConcurrencyTests(DeliveryCase):
    def setUp(self):
        super().setUp()
        self.deliveries = self.services.channel_deliveries
        self.pool = self.enterContext(ThreadPoolExecutor(8))
        self.answer = VisitorService.answer

    def ask(self, number, thread=None, **options):
        return self.receive(inbound(f"E{number}", thread=thread or f"T{number}"), **options)

    def paused(self, before):
        """Runs `before` with the question's conversation right before each answer is written."""
        answer = self.answer

        def wrapped(service, org_id, channel_id, body, **options):
            before(options["delivery_id"])
            return answer(service, org_id, channel_id, body, **options)

        return patch.object(VisitorService, "answer", wrapped)

    def run_now(self, delivery_id, org_id=None):
        return self.pool.submit(self.deliveries.execute, org_id or self.org_id, delivery_id)

    def status_of(self, delivery_id):
        return self.delivery(delivery_id)[0]

    def test_people_are_answered_at_the_same_time_up_to_the_share(self):
        self.assertEqual(self.deliveries.share, 4)
        together = Barrier(4)
        with self.paused(lambda _: together.wait(20)):
            running = [self.run_now(self.ask(number)) for number in range(4)]
            for item in running:
                item.result(30)
        self.assertEqual(len(self.fake.sent), 4)

    def test_one_conversation_is_answered_in_order(self):
        first, second = self.ask(1, "T"), self.ask(2, "T")
        begun, go = Event(), Event()
        with self.paused(lambda delivery_id: (begun.set(), go.wait(20))):
            running = self.run_now(first)
            self.assertTrue(begun.wait(20))
            with self.assertRaises(DeliveryBusy):
                self.deliveries.execute(self.org_id, second)
            self.assertEqual(self.status_of(second), "queued")
            go.set()
            running.result(30)
        self.deliveries.execute(self.org_id, second)
        exchanges = dict(self.query("select id, previous_exchange_id from visitor_exchanges"))
        self.assertEqual(exchanges, {first: None, second: first})

    def test_whichever_task_comes_first_the_oldest_message_is_answered_first(self):
        ids = [self.ask(number, "T") for number in range(3)]
        order = []
        with self.paused(order.append):
            self.deliveries.execute(self.org_id, ids[2])
            for delivery_id in ids:
                self.deliveries.execute(self.org_id, delivery_id)
        self.assertEqual((order, len(self.fake.sent)), (ids, 3))

    def test_two_tasks_for_one_message_send_one_reply(self):
        delivery_id, together = self.ask(1), Barrier(2)

        def run(_):
            together.wait(20)
            try:
                self.deliveries.execute(self.org_id, delivery_id)
            except DeliveryBusy:
                pass

        list(self.pool.map(run, range(2)))
        self.assertEqual((len(self.fake.sent), self.count("visitor_exchanges")), (1, 1))

    def test_a_busy_organization_waits_and_another_does_not(self):
        other = self.create_org("Globex")
        self.go_live(other)
        theirs = self.add_slack(other)
        begun, go = Barrier(3), Event()
        waiting = {self.ask(1), self.ask(2)}
        third = self.ask(3)
        foreign = self.receive(inbound("E1"), org_id=other, channel_id=theirs)
        with patch.object(self.deliveries, "share", 2), self.paused(
                lambda delivery_id: delivery_id in waiting and (begun.wait(20), go.wait(20))):
            running = [self.run_now(item) for item in waiting]
            begun.wait(20)
            with self.assertRaises(DeliveryBusy):
                self.deliveries.execute(self.org_id, third)
            self.deliveries.execute(other, foreign)
            self.assertEqual((self.status_of(third), self.status_of(foreign)), ("queued", "sent"))
            go.set()
            for item in running:
                item.result(30)
            self.deliveries.execute(self.org_id, third)
        self.assertEqual(self.status_of(third), "sent")

    def test_a_failed_reply_does_not_hold_up_its_conversation(self):
        first, second = self.ask(1, "T"), self.ask(2, "T")
        self.fake.outcome = RuntimeError("private")
        self.deliveries.execute(self.org_id, first)
        self.fake.outcome = None
        self.deliveries.execute(self.org_id, second)
        self.assertEqual((self.status_of(first), self.status_of(second)), ("failed", "sent"))

    def test_a_restart_frees_what_a_dead_worker_left_and_keeps_the_order(self):
        first, second = self.ask(1, "T"), self.ask(2, "T")
        with self.database() as db:
            db.execute("update channel_deliveries set status = 'answering', attempts = 1 where id = %s", (first,))
        with self.assertRaises(DeliveryBusy):
            self.deliveries.execute(self.org_id, second)
        restart_worker(self.deliveries, self.org_id)
        order = []
        with self.paused(order.append):
            self.deliveries.execute(self.org_id, second)
        self.assertEqual(order, [first, second])

    def test_switching_off_fails_what_waits_without_an_answer(self):
        first, second = self.ask(1, "T"), self.ask(2, "T")
        with self.database() as db:
            db.execute("update channels set enabled = false where org_id = %s", (self.org_id,))
        for delivery_id in (first, second):
            self.deliveries.execute(self.org_id, delivery_id)
            self.assertEqual(self.status_of(delivery_id), "failed")
        self.assertEqual((self.fake.sent, self.model_calls()), ([], []))

    def test_a_worker_that_stops_leaves_the_newer_message_queued(self):
        first, second = self.ask(1, "T"), self.ask(2, "T")
        with self.paused(lambda _: self.deliveries.stop_event.set()):
            with self.assertRaises(DeliveryBusy):
                self.deliveries.execute(self.org_id, second)
        self.assertEqual((self.status_of(first), self.status_of(second)), ("sent", "queued"))
