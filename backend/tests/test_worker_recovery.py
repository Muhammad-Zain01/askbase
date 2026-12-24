"""A real worker process killed with SIGKILL while it answers, and the one that starts after it."""
import json
import os
import ssl
from contextlib import closing
from dataclasses import replace
from functools import partial
from multiprocessing import get_context
from pathlib import Path
from threading import Event
from time import monotonic, sleep
from unittest import skipUnless
from unittest.mock import patch

from app.repositories.channel_repository import INTERRUPTED
from app.services.agent_service import CHANGE_UNCONFIRMED
from app.workers.celery_queue import create_celery, publish_delivery
from gmail_fixture import ANN, APP_PASSWORD, BOT, FakeGmail, certificate
from recovery_fixture import QUESTION, RecoveryCase, final
from support import REDIS_URL, ProviderHandler
from telegram_fixture import ANN as WRITER, TOKEN, FakeTelegram

BROKER = os.environ.get("TEST_WORKER_REDIS_URL")


class FileAdapter:
    """Sends each reply to a file, where the test can read what another process sent."""

    def __init__(self, path):
        self.path = path

    def send(self, credentials, thread_key, text, reply=None):
        with open(self.path, "a") as file:
            file.write(json.dumps([thread_key, text]) + "\n")


def run_child(config, provider, path, telegram, mail):
    """The real worker, with the real Telegram and Gmail adapters pointed at the servers of the test."""
    from app.channels.gmail import GmailAdapter
    from app.channels.telegram import TelegramAdapter
    from app.workers.worker import run_worker
    from workspace import configure_provider

    configure_provider(provider)
    imap, smtp, certificate = mail
    adapters = {"slack": FileAdapter(path), "telegram": TelegramAdapter(api_url=telegram), "gmail": GmailAdapter(
        "127.0.0.1", imap, "127.0.0.1", smtp, ssl.create_default_context(cafile=certificate), timeout=5)}
    with (patch("app.composition.channel_adapters", lambda: adapters),
          patch("app.tools.outbound.public_addresses", return_value=["127.0.0.1"])):
        run_worker(config)


class KilledWorkerCase(RecoveryCase):
    def setUp(self):
        super().setUp()
        self.queue = self.enterContext(closing(create_celery(BROKER)))
        self.queue.control.purge()
        self.publish = partial(publish_delivery, self.queue)
        self.sent = Path(self.storage.name) / "sent.jsonl"
        self.telegram, self.mail = self.enterContext(FakeTelegram()), self.enterContext(FakeGmail())
        self.telegram.hold = 0.5
        self.model_asked, self.model_resume = Event(), Event()
        self.model_resume.set()
        self.hold_at = None
        original, seen = ProviderHandler.do_POST, [0]

        def paused(handler):
            if handler.path.endswith("/chat/completions"):
                seen[0] += 1
                if seen[0] == self.hold_at:
                    self.model_asked.set()
                    self.model_resume.wait(30)
                    return None
            return original(handler)

        self.enterContext(patch.object(ProviderHandler, "do_POST", paused))
        self.addCleanup(self.model_resume.set)

    def start(self):
        child = get_context("spawn").Process(target=run_child, args=(
            replace(self.settings, redis_url=BROKER), f"http://127.0.0.1:{self.provider.server_port}/api/v1", self.sent,
            self.telegram.url, (self.mail.imap_port, self.mail.smtp_port, certificate()[0])))
        child.start()
        self.addCleanup(lambda: (child.kill(), child.join(10)))
        return child

    def killed_while(self, event, delivery_id):
        """Starts a worker, waits until it is in the middle of `event`, and kills it."""
        child = self.start()
        self.publish(self.org_id, delivery_id)
        self.assertTrue(event.wait(30), "the worker never got there")
        child.kill()
        child.join(10)
        self.assertEqual(self.status(delivery_id)[0], "answering")
        self.model_resume.set()
        self.notes.resume.set()

    def settled(self, delivery_id):
        deadline = monotonic() + 30
        while self.status(delivery_id)[0] not in ("sent", "failed"):
            self.assertLess(monotonic(), deadline, self.status(delivery_id))
            sleep(0.05)
        sleep(0.5)  # Long enough for a wrong second reply to appear.
        lines = self.sent.read_text().splitlines() if self.sent.exists() else []
        return self.status(delivery_id), [json.loads(line)[1] for line in lines]


@skipUnless(BROKER and BROKER != REDIS_URL, "Set a separate TEST_WORKER_REDIS_URL for the worker process")
class KilledWorkerTests(KilledWorkerCase):
    def test_a_worker_killed_while_the_model_writes_is_replaced_and_the_person_gets_one_reply(self):
        self.script(final("Hello.", [], "conversation"), question="Good morning")
        delivery_id = self.message(question="Good morning")
        self.model_resume.clear()
        self.hold_at = 1
        self.killed_while(self.model_asked, delivery_id)
        self.start()
        self.assertEqual(self.settled(delivery_id), (("sent", 2), ["Hello."]))
        self.assertEqual(self.count("visitor_exchanges"), 1)

    def test_a_worker_killed_while_a_change_is_sent_never_sends_it_again(self):
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.message()
        self.notes.resume.clear()
        self.killed_while(self.notes.arrived, delivery_id)
        self.assertEqual(self.records(), ["started"])
        self.start()
        self.assertEqual(self.settled(delivery_id), (("sent", 2), [CHANGE_UNCONFIRMED]))
        self.assertEqual(self.writes(), [{"title": "Gate code 1234"}], "the service got exactly one request")

    def test_the_next_worker_continues_after_the_last_finished_step(self):
        self.script(self.add_note(), self.read_order(), final("Added, and it is open. [1] [2]", [1, 2]))
        delivery_id = self.message()
        self.model_resume.clear()
        self.hold_at = 3
        self.killed_while(self.model_asked, delivery_id)
        self.assertEqual([method for method, _, _ in self.notes.requests], ["POST", "GET"])
        asked = self.chat_calls()
        self.start()
        self.assertEqual(self.settled(delivery_id), (("sent", 2), ["Added, and it is open. [1] [2]"]))
        self.assertEqual([method for method, _, _ in self.notes.requests], ["POST", "GET"], "no tool ran again")
        self.assertEqual(self.chat_calls() - asked, 1, "one model call finished the answer")
        (sources, steps), = self.query("select sources, steps from visitor_exchanges")
        self.assertEqual((len(sources), len(steps)), (2, 2), "both steps and both sources are in the history")
        self.assertEqual(self.query("select count(*) from checkpoints"), [(0,)])

    def test_a_message_whose_workers_are_killed_twice_is_given_up(self):
        self.script(final("Hello.", [], "conversation"), question="Good morning")
        delivery_id = self.message(question="Good morning")
        for call in (1, 2):
            self.model_asked.clear()
            self.model_resume.clear()
            self.hold_at = call
            self.killed_while(self.model_asked, delivery_id)
        self.start()
        self.assertEqual(self.settled(delivery_id), (("failed", 2), []))
        self.assertEqual(self.delivery(delivery_id)[1:3], (INTERRUPTED, None))

    def test_other_waiting_messages_are_answered_after_the_restart(self):
        self.script(final("Hello.", [], "conversation"), question="Good morning")
        first = self.message(question="Good morning", thread="T1")
        self.model_resume.clear()
        self.hold_at = 1
        others = [self.message(f"M{n}", question="Good morning", thread=f"M{n}") for n in range(3)]
        self.killed_while(self.model_asked, first)
        self.start()
        for delivery_id in (first, *others):
            state, replies = self.settled(delivery_id)
            self.assertEqual(state[0], "sent")
        self.assertEqual(len(replies), 4, "one reply for each message")


@skipUnless(BROKER and BROKER != REDIS_URL, "Set a separate TEST_WORKER_REDIS_URL for the worker process")
class ReceivedByWorkerTests(KilledWorkerCase):
    """From the person's message to the reply: workers receive, answer and send it, and one of them is killed."""

    def connect_channel(self, kind, **body):
        made = self.client.post(f"{self.base}/channels/{kind}", json={"name": kind, "allowed_users": [], **body})
        self.assertEqual(made.status_code, 201, made.text)
        channel = made.json()["id"]
        self.client.patch(f"{self.base}/channels/{channel}", json={"enabled": True}).raise_for_status()
        self.services.channels.check(self.org_id, channel)  # Starts after whatever was there before.

    def killed_after_the_change(self, question):
        """The first worker made the change and asked the model for the reply. The next one only has the reply to write."""
        self.script(self.add_note(), final("Added. [1]", [1]), question=question)
        self.model_resume.clear()
        self.hold_at = 2
        child = self.start()
        self.assertTrue(self.model_asked.wait(40), "the worker never got there")
        child.kill()
        child.join(10)
        self.assertEqual(len(self.writes()), 1)
        self.model_resume.set()
        self.start()
        (delivery_id,), = self.query("select id from channel_deliveries")
        state, _ = self.settled(delivery_id)
        self.assertEqual((state, len(self.writes()), self.records()), (("sent", 2), 1, ["done"]))
        self.assertEqual((self.count("channel_deliveries"), self.count("visitor_exchanges")), (1, 1))

    def test_a_telegram_message(self):
        with patch.object(self.services.channels.adapters["telegram"], "api_url", self.telegram.url):
            self.connect_channel("telegram", bot_token=TOKEN)
        self.telegram.deliver(QUESTION)
        self.killed_after_the_change(QUESTION)
        self.assertEqual([(body["chat_id"], body["text"]) for body in self.telegram.calls("sendMessage")], [(WRITER, "Added. [1]")])

    def test_an_email(self):
        with patch.dict(self.services.channels.adapters, {"gmail": self.mail.adapter()}):
            self.connect_channel("gmail", address=BOT, app_password=APP_PASSWORD)
        self.mail.deliver(subject="", body=QUESTION)
        self.killed_after_the_change(QUESTION)
        sent, = self.mail.sent
        self.assertEqual((sent["to"], sent["message"].get_content().strip()), ([ANN], "Added. [1]"))
        self.assertEqual(sent["message"]["In-Reply-To"], "<m1@example.com>")
