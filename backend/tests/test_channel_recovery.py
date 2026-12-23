"""A worker that dies while it answers a channel message: the person still gets one reply, and nothing is changed twice."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

import httpx
from langchain_core.language_models import BaseChatModel

from app.repositories.channel_repository import INTERRUPTED, UNKNOWN_OUTCOME
from app.repositories.visitor_repository import VisitorRepository
from app.services.agent_service import CHANGE_UNCONFIRMED
from channel_fixture import inbound
from recovery_fixture import QUESTION, Died, RecoveryCase, dies_after, dies_after_sending, final
from support import chat_result
from test_channels import DeliveryCase


def dies_at_model_call(number):
    """Right before the model is asked for the given time, so everything until then has happened."""
    return dies_after(BaseChatModel, "ainvoke", number, before=True)


class InterruptedAnswerTests(DeliveryCase):
    crash, restart, status = RecoveryCase.crash, RecoveryCase.restart, RecoveryCase.status
    replies = RecoveryCase.replies

    def test_a_message_cut_off_at_any_model_call_gets_one_reply(self):
        for number in (1, 2):
            with self.subTest(call=number):
                delivery_id = self.receive_one(f"E{number}")
                with dies_at_model_call(number):
                    self.crash(delivery_id)
                self.fake.sent.clear()
                self.restart(delivery_id)
                self.assertEqual(self.status(delivery_id), ("sent", 2))
                self.assertEqual(len(self.replies), 1)
                self.assertIn("30 days", self.replies[0])
        self.assertEqual(self.count("visitor_exchanges"), 2, "one exchange for each message")
        self.assertEqual(self.query("select distinct status from visitor_exchanges"), [("answered",)])

    def receive_one(self, external_id):
        return self.receive(inbound(external_id, thread=external_id))

    def test_a_message_that_kills_every_worker_is_given_up(self):
        delivery_id = self.receive_one("E1")
        with dies_at_model_call(1):
            self.crash(delivery_id)
        with dies_at_model_call(1):
            with self.assertRaises(Died):
                self.restart(delivery_id)
        self.publish_delivery.reset_mock()
        self.restart(delivery_id)
        self.assertEqual(self.delivery(delivery_id)[:3], ("failed", INTERRUPTED, None))
        self.assertEqual((self.replies, self.publish_delivery.call_count), ([], 0))

    def test_a_crash_after_the_answer_was_saved_keeps_one_exchange(self):
        delivery_id = self.receive_one("E1")
        finish = VisitorRepository.finish

        def saved_then_gone(*args):
            finish(*args)
            raise Died()

        with patch.object(VisitorRepository, "finish", saved_then_gone):
            self.crash(delivery_id)
        self.assertEqual(self.count("visitor_exchanges"), 1)
        self.restart(delivery_id)
        self.assertEqual((len(self.replies), self.count("visitor_exchanges")), (1, 1))
        self.assertEqual(self.delivery(delivery_id)[3], delivery_id, "the delivery points at its own exchange")

    def test_a_channel_off_or_removed_after_the_crash_answers_nothing(self):
        for number, close in enumerate(("off", "removed")):
            with self.subTest(close):
                channel = self.add_slack(name=f"Slack {number}")
                delivery_id = self.receive(inbound(f"E{number}"), channel_id=channel)
                with dies_at_model_call(1):
                    self.crash(delivery_id)
                url = f"{self.base}/channels/{channel}"
                response = self.client.patch(url, json={"enabled": False}) if close == "off" else self.client.delete(url)
                self.assertLess(response.status_code, 300, response.text)
                self.provider.requests.clear()
                self.restart(delivery_id)
                left = self.query("select status, reason from channel_deliveries where id = %s", delivery_id)
                self.assertEqual(left, [("failed", "This channel is not available.")] if close == "off" else [])
                self.assertEqual((self.replies, self.provider.requests), ([], []))

    def test_a_follow_up_continues_the_thread_after_a_recovered_answer(self):
        first = self.receive_one("T")
        with dies_at_model_call(2):
            self.crash(first)
        self.restart(first)
        second = self.deliver(inbound("E9", thread="T", text="And how long is that?"))
        rows = dict(self.query("select id, previous_exchange_id from visitor_exchanges"))
        self.assertEqual(rows, {first: None, second: first})

    def test_two_workers_recovering_together_answer_once(self):
        delivery_id = self.receive_one("E1")
        with dies_at_model_call(1):
            self.crash(delivery_id)
        barrier = Barrier(2)

        def worker(_):
            barrier.wait()
            self.restart(delivery_id)

        with ThreadPoolExecutor(2) as pool:
            list(pool.map(worker, range(2)))
        self.assertEqual((len(self.replies), self.status(delivery_id)), (1, ("sent", 2)))


class InterruptedChangeTests(RecoveryCase):
    def test_a_change_is_sent_once_and_recorded(self):
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.message()
        self.run_delivery(delivery_id)
        self.assertEqual((self.status(delivery_id), self.replies, self.records()), (("sent", 1), ["Added."], ["done"]))
        self.assertEqual(self.writes(), [{"title": "Gate code 1234"}])
        saved = str(self.query("select * from tool_writes"))
        self.assertNotIn("Gate", saved, "the record holds no argument")

    def test_a_crash_after_the_change_left_never_sends_it_again(self):
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.message()
        with dies_after_sending():
            self.crash(delivery_id)
        self.assertEqual(self.records(), ["started"])
        self.restart(delivery_id)
        self.assertEqual((self.replies, len(self.writes())), ([CHANGE_UNCONFIRMED], 1))
        self.assertEqual(self.query("select answer, status from visitor_exchanges"), [(CHANGE_UNCONFIRMED, "conversation")])

    def test_a_crash_between_the_record_and_the_send_errs_on_the_safe_side(self):
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.message()
        with dies_after(httpx.AsyncHTTPTransport, "handle_async_request", 1, before=True):
            self.crash(delivery_id)
        self.assertEqual((self.records(), self.writes()), (["started"], []))
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.writes()), ([CHANGE_UNCONFIRMED], []))

    def refused_then_cut_off(self):
        self.notes.statuses = [422]
        delivery_id = self.message()
        with dies_at_model_call(2):
            self.crash(delivery_id)
        self.assertEqual((self.records(), len(self.writes())), (["failed"], 1))
        return delivery_id

    def test_a_refused_change_is_explained_and_not_sent_again(self):
        self.script(self.add_note(), final("The service refused the note.", [], "conversation"))
        delivery_id = self.refused_then_cut_off()
        self.restart(delivery_id)
        self.assertEqual(self.status(delivery_id)[0], "sent")
        self.assertEqual((self.records(), len(self.writes())), (["failed"], 1))

    def test_a_refused_change_may_be_sent_when_the_answer_starts_over(self):
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.refused_then_cut_off()
        self.services.checkpoints.delete(self.org_id, delivery_id)
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.records(), len(self.writes())), (["Added."], ["done"], 2))

    def test_a_change_without_a_readable_answer_stays_unknown(self):
        self.script(self.add_note(), final("Failed.", [], "conversation"))
        self.notes.statuses = [503]
        self.run_delivery(self.message())
        self.assertEqual((self.replies, self.records(), len(self.writes())), ([CHANGE_UNCONFIRMED], ["started"], 1))

    def test_the_same_change_in_a_new_message_is_a_new_request(self):
        self.script(self.add_note(), final("Added.", [1]))
        for name in ("E1", "E2"):
            self.run_delivery(self.message(name))
        self.assertEqual((len(self.writes()), self.records()), (2, ["done", "done"]))

    def test_reads_and_other_entry_points_record_nothing(self):
        self.script(self.read_order(), final("Open. [1]", [1]), question="What is the status of order 42?")
        self.run_delivery(self.message(question="What is the status of order 42?"))
        self.script(self.add_note(), final("Added.", [1]))
        reply = self.client.post(f"{self.public()}/chat", json={"question": QUESTION})
        self.assertEqual(chat_result(reply)["answer"], "Added.")
        self.assertEqual((len(self.writes()), self.records()), (1, []))

    def test_records_stay_inside_their_organization_and_go_with_the_channel(self):
        other = self.create_org("Globex")
        delivery_id = self.message()
        writes = self.services.tools.writes
        self.assertTrue(writes.begin(self.org_id, delivery_id, "key"))
        self.assertFalse(writes.begin(self.org_id, delivery_id, "key"))
        self.assertFalse(writes.begin(other, delivery_id, "key"), "another organization cannot take the record over")
        self.assertEqual(writes.statuses(other, delivery_id), set())
        writes.finish(other, delivery_id, "key", made=False)
        self.assertEqual(writes.statuses(self.org_id, delivery_id), {"started"})
        writes.finish(self.org_id, delivery_id, "key", made=False)
        barrier = Barrier(8)

        def begin(_):
            barrier.wait()
            return writes.begin(self.org_id, delivery_id, "key")

        with ThreadPoolExecutor(8) as pool:
            self.assertEqual(sorted(pool.map(begin, range(8))), [False] * 7 + [True], "one caller wins")
        self.client.delete(f"{self.base}/channels/{self.slacks[self.org_id]}").raise_for_status()
        self.assertEqual(self.records(), [])

    def test_a_reply_cut_off_while_sending_is_not_repeated_after_a_change(self):
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.message()
        self.fake.outcome = Died()
        with self.assertRaises(Died):
            self.run_delivery(delivery_id)
        self.fake.outcome = None
        self.restart(delivery_id)
        self.assertEqual(self.delivery(delivery_id)[:2], ("failed", UNKNOWN_OUTCOME))
        self.assertEqual((self.replies, len(self.writes())), ([], 1))
