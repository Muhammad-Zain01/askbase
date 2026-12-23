"""Interrupted answers through the real Gmail and Telegram adapters, against local servers."""
from types import SimpleNamespace
from unittest.mock import patch

import httpx

from app.services.agent_service import CHANGE_UNCONFIRMED
from gmail_fixture import ANN, APP_PASSWORD, BOT, FakeGmail
from recovery_fixture import QUESTION, Died, final
from telegram_fixture import ANN as WRITER, TOKEN, FakeTelegram
from test_answer_resume import ResumeCase, dies_at_model_call


class PushCase(ResumeCase):
    """Messages arrive and replies leave through the adapter. `kind` is the channel."""

    kind = None

    def connect_channel(self, **body):
        made = self.client.post(f"{self.base}/channels/{self.kind}", json={"name": "Push", "allowed_users": [], **body})
        self.assertEqual(made.status_code, 201, made.text)
        self.channel = made.json()["id"]
        self.client.patch(f"{self.base}/channels/{self.channel}", json={"enabled": True}).raise_for_status()

    def script(self, *replies, question=None):
        self.plan = list(replies)

    def check(self):
        return self.services.channels.check(self.org_id, self.channel)

    def message(self, external_id="E1", **_):
        self.clear_rate_limits()
        self.write(external_id)
        self.check()
        (delivery_id, question), = self.query("select id, question from channel_deliveries where status = 'queued'")
        self.provider.scripts[question] = self.plan
        return delivery_id

    def restart(self, *delivery_ids, org_id=None):
        """A new worker also reads the mailbox or chat again."""
        before = self.count("channel_deliveries")
        self.check()
        self.assertEqual(self.count("channel_deliveries"), before, "the message is not received twice")
        super().restart(*delivery_ids, org_id=org_id)


class PushTests:
    """The same checks for each channel."""

    def dies_once_the_change_arrived(self):
        """Only the change counts: showing that the bot is typing is a request too."""
        original, notes = httpx.AsyncHTTPTransport.handle_async_request, self.notes

        async def send(transport, request):
            response = await original(transport, request)
            if request.method == "POST" and request.url.port == notes.server_port:
                raise Died()
            return response

        return patch.object(httpx.AsyncHTTPTransport, "handle_async_request", send)

    def test_every_crash_point_of_a_read_and_a_change(self):
        self.script(self.read_order(), self.add_note(), final("Open, and added. [1] [2]", [1, 2]))
        points, unsure = self.every_crash_point(writes=1)
        self.assertLessEqual(unsure, 3, points)

    def test_a_continued_reply_reaches_the_person_who_wrote(self):
        self.script(self.search(), final("30 days. [1]", [1]))
        delivery_id = self.message("first")
        with dies_at_model_call(2):
            self.crash(delivery_id)
        self.assertEqual(self.replies, [])
        self.provider.requests.clear()
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.chat_calls()), (["30 days. [1]"], 1))
        self.addressed("first")

    def test_a_change_cut_off_while_it_is_sent_is_reported_as_uncertain(self):
        self.script(self.add_note(), final("Added.", [1]))
        delivery_id = self.message("first")
        with self.dies_once_the_change_arrived():
            self.crash(delivery_id)
        self.assertEqual(self.records(), ["started"])
        self.restart(delivery_id)
        self.assertEqual((self.replies, len(self.writes())), ([CHANGE_UNCONFIRMED], 1))
        self.addressed("first")


class GmailResumeTests(PushTests, PushCase):
    kind = "gmail"

    def setUp(self):
        super().setUp()
        self.fake = self.enterContext(FakeGmail())
        self.enterContext(patch.dict(self.services.channels.adapters, {"gmail": self.fake.adapter()}))
        self.enterContext(patch.dict(self.deliveries.adapters, {"gmail": self.services.channels.adapters["gmail"]}))
        self.connect_channel(address=BOT, app_password=APP_PASSWORD)

    def write(self, name):
        self.fake.deliver(subject="Order 42", body=QUESTION, message_id=f"<{name}@example.com>")

    @property
    def replies(self):
        return [item["message"].get_content().strip() for item in self.fake.sent]

    def addressed(self, name):
        sent, = self.fake.sent
        self.assertEqual((sent["to"], sent["message"]["In-Reply-To"]), ([ANN], f"<{name}@example.com>"))
        self.assertEqual(self.fake.mutations(), [])


class TelegramResumeTests(PushTests, PushCase):
    kind = "telegram"

    def setUp(self):
        super().setUp()
        self.telegram = self.enterContext(FakeTelegram())
        # What the shared checks clear between answers.
        self.fake = SimpleNamespace(sent=self.telegram.requests)
        self.enterContext(patch.object(self.services.channels.adapters["telegram"], "api_url", self.telegram.url))
        self.connect_channel(bot_token=TOKEN)

    def write(self, name):
        self.telegram.deliver(QUESTION)

    @property
    def replies(self):
        return [body["text"] for body in self.telegram.calls("sendMessage")]

    def addressed(self, name):
        body, = self.telegram.calls("sendMessage")
        self.assertEqual(body["chat_id"], WRITER)
