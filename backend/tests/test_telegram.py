"""Telegram end to end through the API, the chat check and the delivery worker, against a local Bot API."""
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event, Lock, Thread
from unittest.mock import patch

import pytest
from sqlalchemy import inspect

from app.channels.adapter import PolledAdapter, TypingAdapter, WebhookAdapter
from app.channels.telegram import (
    MAX_AGE_SECONDS, MAX_REPLY_UNITS, MAX_UPDATES, OFFSET_SECONDS, TELEGRAM_API, WAIT_SECONDS, TelegramAdapter,
)
from app.channels.text import split, units
from app.core.errors import ServiceError
from app.tools.prompts import CHANNEL_FORMATTING, FORM_CHANNELS, NO_SOURCE_LIST, SOURCE_LIST
from app.workers.worker import poll_chats
from postgres import migrate_to, test_schema as isolated_schema
from support import final
from channel_fixture import restart_worker
from telegram_fixture import ANN, BOB, BOT_ID, OTHER_ID, OTHER_TOKEN, TOKEN, FakeTelegram
from test_assistant import AssistantCase

QUESTION = "How long are returns accepted?"
SENTINEL = "private-telegram-token"


class TelegramCase(AssistantCase):
    def setUp(self):
        super().setUp()
        self.telegram = self.enterContext(FakeTelegram())
        self.adapter = self.services.channels.adapters["telegram"]
        self.enterContext(patch.object(self.adapter, "api_url", self.telegram.url))
        self.deliveries = self.services.channel_deliveries

    def query(self, sql, *args):
        with self.database() as db:
            cursor = db.execute(sql, args)
            return cursor.fetchall() if cursor.description else []

    def count(self, table, org_id=None):
        return self.query(f"select count(*) from {table} where org_id = %s", org_id or self.org_id)[0][0]

    def model_calls(self):
        return [body for path, body in self.provider.requests
                if path.endswith("/chat/completions") and body["messages"][-1]["role"] == "user"]

    def post(self, org_id=None, *, token=TOKEN, users=(), name="Telegram"):
        return self.client.post(f"{self.base_of(org_id or self.org_id)}/channels/telegram",
                                json={"name": name, "bot_token": token, "allowed_users": list(users)})

    def connect(self, org_id=None, **options):
        response = self.post(org_id, **options)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def live(self, org_id=None, **options):
        """A version published, a bot connected and on."""
        self.go_live(org_id)
        row = self.connect(org_id, **options)
        url = f"{self.base_of(org_id or self.org_id)}/channels/{row['id']}"
        self.assertEqual(self.client.patch(url, json={"enabled": True}).status_code, 200)
        return row["id"]

    def check(self, org_id=None, channel_id=None):
        org_id = org_id or self.org_id
        return self.services.channels.check(org_id, channel_id or self.channel_id("telegram", org_id) or "removed")

    def deliver_all(self, org_id=None):
        for (delivery_id,) in self.query("select id from channel_deliveries where org_id = %s and status = 'queued' "
                                         "order by created_at", org_id or self.org_id):
            self.deliveries.execute(org_id or self.org_id, delivery_id)

    def row(self, org_id=None):
        channels = self.client.get(f"{self.base_of(org_id or self.org_id)}/channels").json()
        return next(item for item in channels if item["kind"] == "telegram")

    def state(self, org_id=None):
        return self.query("select state from channels where org_id = %s and kind = 'telegram'", org_id or self.org_id)[0][0]

    def sent(self, token=TOKEN):
        return self.telegram.calls("sendMessage", token)

    def statuses(self):
        return self.query("select status, reason from channel_deliveries order by created_at")


class SetupTests(TelegramCase):
    def test_a_connected_bot_is_listed_as_off_with_its_username_and_an_encrypted_token(self):
        body = self.connect(users=["@Ann_Lee", "5002", "@ann_lee"])
        self.assertEqual((body["kind"], body["enabled"], body["status"], body["webhook_url"]), ("telegram", False, "off", None))
        self.assertEqual(body["config"], {"bot_id": str(BOT_ID), "username": "Askbase_Bot", "allowed_users": ["@ann_lee", "5002"]})
        secret, = self.query("select secret from channels where kind = 'telegram'")[0]
        self.assertNotIn(SENTINEL, secret + json.dumps(body) + self.client.get(f"{self.base}/channels").text)
        self.assertEqual(self.services.channels.credentials(self.org_id, body["id"]), {"bot_token": TOKEN})

    def test_bad_tokens_users_and_names_are_refused_and_create_nothing(self):
        for body in ({"bot_token": "abc"}, {"bot_token": TOKEN + "/../getMe"}, {"bot_token": TOKEN + "?x=1"}, {"bot_token": ""},
                     {"allowed_users": ["ann"]}, {"allowed_users": ["ann@example.com"]}, {"allowed_users": ["-100"]},
                     {"allowed_users": ["@ab"]}, {"allowed_users": [str(n) for n in range(1, 52)]}, {"name": " "}, {"extra": 1}):
            with self.subTest(body):
                response = self.client.post(f"{self.base}/channels/telegram", json={"name": "T", "bot_token": TOKEN, **body})
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.telegram.requests, [], "nothing malformed reaches Telegram")
        self.telegram.bots.pop(TOKEN)
        response = self.post()
        self.assertEqual((response.status_code, response.json()["detail"][:32]), (502, "Telegram rejected the bot token."))
        self.assertEqual(self.count("channels"), 2)

    def test_a_bot_with_a_webhook_is_refused_and_its_webhook_is_left_alone(self):
        self.telegram.webhooks[BOT_ID] = "https://other.example.com/private-hook"
        response = self.post()
        self.assertEqual(response.status_code, 409)
        self.assertIn("another service", response.json()["detail"])
        self.assertNotIn("private-hook", response.text)
        self.assertEqual((self.count("channels"), {method for _, method, _ in self.telegram.requests}), (2, {"getMe", "getWebhookInfo"}))

    def test_a_bot_or_name_in_use_is_refused_before_any_message_is_read(self):
        self.live()
        self.telegram.deliver()
        reads = len(self.telegram.calls("getUpdates"))
        for options, detail in (({"name": "Second"}, "This Telegram bot is already connected to another channel."),
                                ({"token": OTHER_TOKEN}, "A channel with this name already exists.")):
            response = self.post(**options)
            self.assertEqual((response.status_code, response.json()["detail"]), (409, detail))
        self.assertEqual(len(self.telegram.calls("getUpdates")), reads)
        self.assertEqual(self.check(), 1, "the waiting message still reaches the channel that owns the bot")

    def test_two_requests_for_one_bot_connect_it_once(self):
        barrier, fetch = Barrier(2), self.adapter.fetch

        def together(credentials, cursor):
            barrier.wait(20)
            return fetch(credentials, cursor)

        with patch.object(self.adapter, "fetch", together), ThreadPoolExecutor(2) as pool:
            answers = list(pool.map(lambda name: self.post(name=name).status_code, ("One", "Two")))
        self.assertEqual((sorted(answers), self.count("channels")), ([201, 409], 3))

    def test_a_replaced_token_must_be_the_same_bots_and_keeps_everything_else(self):
        self.live(users=["@ann_lee"])
        before, url = self.state(), f"{self.channel_url('telegram')}/credentials"
        response = self.client.put(url, json={"bot_token": OTHER_TOKEN})
        self.assertEqual((response.status_code, "different bot" in response.json()["detail"]), (409, True))
        renewed = TOKEN[:-4] + "zzzz"
        self.telegram.bots[renewed] = {**self.telegram.bots.pop(TOKEN), "username": "renamed_bot"}
        self.assertEqual(self.client.put(url, json={"bot_token": TOKEN}).status_code, 502)
        response = self.client.put(url, json={"bot_token": renewed})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["config"], {"bot_id": str(BOT_ID), "username": "renamed_bot", "allowed_users": ["@ann_lee"]})
        self.assertEqual((self.state()["cursor"], response.json()["enabled"]), (before["cursor"], True))
        self.assertEqual(self.client.put(url, json={"app_password": "abcdefghijklmnop"}).status_code, 404)

    def test_saving_allowed_people_keeps_the_bot_and_cannot_change_it(self):
        self.connect()
        url = self.channel_url("telegram")
        response = self.client.patch(url, json={"config": {"allowed_users": ["@Bob_Ray"], "bot_id": "1", "username": "evil"}})
        self.assertEqual(response.json()["config"], {"bot_id": str(BOT_ID), "username": "Askbase_Bot", "allowed_users": ["@bob_ray"]})
        self.assertEqual(self.client.patch(url, json={"config": {"allowed_users": ["bob"]}}).status_code, 422)
        self.assertEqual(self.client.patch(url, json={"config": {"title": "x"}}).status_code, 422)
        self.assertEqual(self.client.patch(url, json={"config": {"allowed_users": []}}).json()["config"]["allowed_users"], [])

    def test_the_connection_test_names_the_bot_and_a_failure_needs_attention_until_it_works(self):
        self.live()
        url = f"{self.channel_url('telegram')}/test"
        self.assertEqual(self.client.post(url).json(), {"username": "Askbase_Bot", "name": "AskBase"})
        bot = self.telegram.bots.pop(TOKEN)
        self.assertEqual(self.client.post(url).status_code, 502)
        self.assertEqual((self.row()["status"], self.row()["error"][:17]), ("attention", "Telegram rejected"))
        self.telegram.bots[TOKEN] = bot
        self.assertEqual(self.client.post(url).status_code, 200)
        self.assertEqual((self.row()["status"], self.row()["error"]), ("connected", None))

    def test_removing_deletes_the_token_and_keeps_the_conversation(self):
        self.live()
        self.telegram.deliver()
        self.check()
        self.deliver_all()
        self.assertEqual(self.client.delete(self.channel_url("telegram")).status_code, 204)
        self.assertEqual(self.query("select channel_kind, channel_id from visitor_exchanges"), [("telegram", None)])
        self.assertEqual((self.check(), self.services.channels.polled("telegram"), self.count("channel_deliveries")), (0, [], 0))

    def test_members_and_signed_out_people_cannot_manage_telegram(self):
        self.connect()
        channel = self.channel_url("telegram")
        requests = [("post", f"{self.base}/channels/telegram", {"name": "T", "bot_token": OTHER_TOKEN}), ("post", f"{channel}/test", {}),
                    ("put", f"{channel}/credentials", {"bot_token": TOKEN}), ("patch", channel, {"enabled": False})]
        with self.database() as db:
            db.execute("update memberships set role = 'member' where org_id = %s", (self.org_id,))
        self.assertEqual([getattr(self.client, method)(url, json=body).status_code for method, url, body in requests], [403] * 4)
        self.client.cookies.clear()
        self.assertEqual([getattr(self.client, method)(url, json=body).status_code for method, url, body in requests], [401] * 4)

    def test_the_adapter_is_polled_shows_typing_and_has_no_webhook(self):
        self.assertTrue(isinstance(self.adapter, PolledAdapter) and isinstance(self.adapter, TypingAdapter))
        self.assertFalse(isinstance(self.adapter, WebhookAdapter))
        self.assertEqual(TelegramAdapter().api_url, TELEGRAM_API)
        self.connect()
        channel = self.channel_id("telegram")
        self.assertEqual(self.client.post(f"/api/v1/channels/{channel}/webhook", content=b"{}").status_code, 404)


class ConversationTests(TelegramCase):
    def test_a_message_is_answered_once_in_its_chat_with_plain_text(self):
        self.live()
        self.telegram.deliver()
        self.assertEqual((self.check(), self.publish_delivery.call_count, self.sent()), (1, 1, []))
        self.deliver_all()
        reply, = self.sent()
        self.assertEqual((reply["chat_id"], reply["link_preview_options"]), (ANN, {"is_disabled": True}))
        self.assertIn("30 days", reply["text"])
        self.assertTrue({"parse_mode", "message_thread_id"}.isdisjoint(reply))
        self.assertEqual(self.query("select channel_kind, sender, question from visitor_exchanges"), [("telegram", str(ANN), QUESTION)])
        self.assertEqual((self.check(), len(self.sent()), self.statuses()), (0, 1, [("sent", None)]))
        listed = self.client.get(f"{self.base}/visitors/conversations?channel_id={self.channel_id('telegram')}").json()
        self.assertEqual(listed["total"], 1)

    def test_a_chat_continues_and_other_people_and_topics_are_separate(self):
        self.live()
        self.telegram.deliver("How long are returns accepted?")
        self.telegram.deliver("And refunds?")
        self.telegram.deliver("Something else?", user=BOB, username=None)
        self.telegram.deliver("In a topic?", is_topic_message=True, message_thread_id=77)
        self.assertEqual(self.check(), 4)
        self.deliver_all()
        rows = {question: (id_, conversation, previous) for id_, conversation, previous, question in self.query(
            "select id, conversation_id, previous_exchange_id, question from visitor_exchanges")}
        first = rows["How long are returns accepted?"]
        self.assertEqual(rows["And refunds?"][1:], (first[1], first[0]))
        for separate in ("Something else?", "In a topic?"):
            self.assertEqual((rows[separate][2], rows[separate][1] != first[1]), (None, True))
        self.assertEqual([(m["chat_id"], m.get("message_thread_id")) for m in self.sent()], [(ANN, None), (ANN, None), (BOB, None), (ANN, 77)])

    def test_start_is_answered_by_the_model_without_its_payload(self):
        self.provider.scripts["/start"] = [final("Hello! Ask me about returns.", [], "conversation")]
        self.live()
        for text in ("/start", "/start private-payload", "/start@Askbase_Bot"):
            self.telegram.deliver(text)
        self.assertEqual(self.check(), 3)
        self.deliver_all()
        self.assertEqual([m["text"] for m in self.sent()], ["Hello! Ask me about returns."] * 3)
        self.assertEqual(self.query("select distinct question, status from visitor_exchanges"), [("/start", "conversation")])
        self.assertNotIn("private-payload", json.dumps(self.provider.requests))
        self.assertIn("/start only means", self.model_calls()[0]["messages"][0]["content"])

    def test_the_prompt_carries_the_telegram_line_and_the_channels_instructions_only_there(self):
        self.live()
        self.client.patch(self.channel_url("telegram"), json={"instructions": "Mention shipping."})
        self.telegram.deliver()
        self.check()
        self.deliver_all()
        prompt = self.model_calls()[0]["messages"][0]["content"]
        for line in (CHANNEL_FORMATTING["telegram"], SOURCE_LIST["telegram"], "Mention shipping."):
            self.assertIn(line, prompt)
        self.assertNotIn(self.telegram.bots[TOKEN]["username"], json.dumps(self.model_calls()))
        self.assertNotIn("Ann", json.dumps(self.model_calls()), "a sender's name never reaches the model")
        self.assertNotIn("telegram", FORM_CHANNELS)
        self.client.patch(f"{self.base}/assistant", json={"show_sources": False})
        self.telegram.deliver("And refunds?")
        self.check()
        self.deliver_all()
        self.assertIn(NO_SOURCE_LIST, self.model_calls()[-1]["messages"][0]["content"])

    def test_a_long_answer_arrives_in_order_and_is_never_sent_again_when_a_part_fails(self):
        answer = ("Paragraph with 😀 words. " * 60 + "\n\n") * 6
        self.provider.scripts["Long?"] = [final(answer.strip(), [], "conversation")] * 2
        self.live()
        self.telegram.deliver("Long?")
        self.check()
        self.deliver_all()
        parts = [m["text"] for m in self.sent()]
        self.assertGreater(len(parts), 2)
        self.assertEqual("".join(parts), answer.strip())
        real, attempts = self.adapter.call, []

        def second_fails(method, *args, **kwargs):
            if method == "sendMessage":
                attempts.append(method)
                if len(attempts) == 2:
                    raise ServiceError(502, "Telegram could not be reached. Try again.")
            return real(method, *args, **kwargs)

        self.telegram.deliver("Long?")
        self.check()
        with patch.object(self.adapter, "call", second_fails):
            self.deliver_all()
            restart_worker(self.deliveries, self.org_id)
            self.deliver_all()
        self.assertEqual((len(attempts), len(self.sent()), self.statuses()[-1][0]), (2, len(parts) + 1, "failed"))


class IgnoredTests(TelegramCase):
    def test_everything_else_is_ignored_without_a_model_call_and_still_moves_the_cursor(self):
        self.live(users=["@ann_lee"])
        group = {"id": -100123, "type": "supergroup", "title": "Team"}
        now = time.time()
        for options in ({"chat": group}, {"chat": {**group, "type": "channel"}}, {"text": None, "photo": [{"file_id": "x"}], "caption": "Hi"},
                        {"text": " "}, {"text": "x" * 1001}, {"user": BOB, "username": "bob_ray"}, {"user": BOB, "username": None},
                        {"key": "edited_message"}, {"at": now - MAX_AGE_SECONDS - 60}):
            self.telegram.deliver(**options)
        self.telegram.deliver()["message"]["from"]["is_bot"] = True
        self.telegram.deliver()["message"].pop("from")
        last = self.telegram.deliver(text=None, new_chat_title="x")["update_id"]
        for _ in range(3):
            self.assertEqual(self.check(), 0)
        self.assertEqual((self.count("channel_deliveries"), self.count("visitor_exchanges"), self.model_calls(), self.sent()), (0, 0, [], []))
        self.assertEqual((self.state()["cursor"]["offset"], self.telegram.queues[BOT_ID]), (last + 1, []))

    def test_the_allow_list_takes_a_username_in_any_case_or_an_id(self):
        self.live(users=["@ANN_lee", str(BOB)])
        self.telegram.deliver(username="ann_LEE")
        self.telegram.deliver(user=BOB, username=None)
        self.telegram.deliver(user=5003, username="ann_lee2")
        self.assertEqual(self.check(), 2)

    def test_a_channel_that_is_off_or_has_no_version_reads_and_answers_nothing(self):
        self.connect()
        self.assertEqual(self.client.patch(self.channel_url("telegram"), json={"enabled": True}).status_code, 409)
        reads = len(self.telegram.requests)
        self.telegram.deliver()
        self.assertEqual((self.check(), len(self.telegram.requests), self.services.channels.polled("telegram")), (0, reads, []))

    def test_a_sender_over_the_limit_is_ignored(self):
        self.live()
        limit = self.settings.visitor_rate_limit
        for number in range(limit + 2):
            self.telegram.deliver(f"Question {number}?")
        self.assertEqual(sum(self.check() for _ in range(limit // MAX_UPDATES + 1)), limit)


class CursorTests(TelegramCase):
    def test_messages_sent_before_connecting_are_never_answered(self):
        for _ in range(3):
            self.telegram.deliver("Old?")
        self.live()
        self.assertEqual(self.check(), 0)
        self.telegram.deliver()
        self.assertEqual(self.check(), 1)

    def test_a_new_bot_without_messages_answers_its_first_one(self):
        self.live()
        self.assertIsNone(self.state()["cursor"]["offset"])
        self.telegram.deliver()
        self.assertEqual((self.check(), self.check()), (1, 0))

    def test_each_request_waits_and_asks_for_messages_only(self):
        self.live()
        self.check()
        self.assertEqual(self.telegram.calls("getUpdates")[-1],
                         {"limit": MAX_UPDATES, "timeout": WAIT_SECONDS, "allowed_updates": ["message"]})

    def test_a_quiet_bot_writes_nothing(self):
        self.live()
        self.telegram.deliver()
        self.check()
        with patch.object(self.services.channels.channels, "merge_state") as write:
            self.assertEqual((self.check(), self.check()), (0, 0))
        write.assert_not_called()
        self.assertEqual(self.query("select count(*) from usage_attempts where operation in ('api_get', 'api_write', 'poll')"), [(0,)],
                         "checking for messages is not usage")

    def test_an_offset_older_than_six_days_is_dropped_since_telegram_restarts_its_ids(self):
        self.live()
        self.telegram.deliver()
        self.check()
        self.check()  # Confirms the message, as the next check always does.
        self.telegram.next_update = 5
        later = time.time() + OFFSET_SECONDS + 1
        self.telegram.deliver("After a week?", at=later)
        with patch.object(self.adapter, "clock", lambda: later):
            self.assertEqual((self.check(), self.check()), (1, 0))
        reads = self.telegram.calls("getUpdates")
        self.assertEqual(("offset" in reads[-2], reads[-1]["offset"]), (False, 6))

    def test_a_check_that_stops_midway_resumes_and_answers_each_message_once(self):
        self.live()
        for number in range(3):
            self.telegram.deliver(f"Question {number}?")
        real, seen = self.services.channels.deliveries.insert, []

        def dies_after_storing(*args, **kwargs):
            result = real(*args, **kwargs)
            seen.append(kwargs["question"])
            if len(seen) == 2:
                raise RuntimeError("the worker died")
            return result

        with patch.object(self.services.channels.deliveries, "insert", dies_after_storing), self.assertRaises(RuntimeError):
            self.check()
        self.check()
        self.deliver_all()
        self.assertEqual((self.count("channel_deliveries"), len(self.sent())), (3, 3))

    def test_the_largest_possible_batch_is_read(self):
        self.live()
        quoted = {"message_id": 1, "date": 1, "chat": {"id": ANN, "type": "private"}, "text": "😀" * 4096,
                  "entities": [{"type": "custom_emoji", "offset": n, "length": 2, "custom_emoji_id": "5" * 19} for n in range(100)]}
        for _ in range(MAX_UPDATES):
            self.telegram.deliver("😀" * 4096, reply_to_message=quoted)
        self.telegram.deliver()
        self.assertEqual((self.check(), self.check()), (0, 1))


class CompetingChecksTests(TelegramCase):
    def test_two_checks_at_once_store_a_message_once(self):
        self.live()
        self.telegram.deliver()
        barrier, updates = Barrier(2), self.adapter.updates

        def together(*args):
            found = updates(*args)
            barrier.wait(20)
            return found

        with patch.object(self.adapter, "updates", together), ThreadPoolExecutor(2) as pool:
            queued = list(pool.map(lambda _: self.check(), range(2)))
        self.assertEqual((sorted(queued), self.count("channel_deliveries"), self.publish_delivery.call_count), ([0, 1], 1, 1))

    def test_a_message_is_stored_while_a_reply_is_being_written(self):
        """The check takes no organization lock, which the delivery holds until the model has answered."""
        self.live()
        self.telegram.deliver()
        self.check()
        writing, release, answer = Event(), Event(), self.services.visitors.answer

        def slow(*args, **kwargs):
            writing.set()
            release.wait(20)
            return answer(*args, **kwargs)

        with patch.object(self.services.visitors, "answer", slow):
            thread = Thread(target=self.deliver_all)
            thread.start()
            self.assertTrue(writing.wait(20))
            self.telegram.deliver("And refunds?")
            self.assertEqual(self.check(), 1)
            release.set()
            thread.join(30)
        self.assertEqual(self.query("select status, count(*) from channel_deliveries group by status order by status"), [("queued", 1), ("sent", 1)])


class FailureTests(TelegramCase):
    def test_each_refusal_is_application_text_that_clears_when_telegram_answers_again(self):
        self.live()
        cursor = self.state()["cursor"]
        for status, start in ((401, "Telegram rejected the bot token"), (404, "Telegram rejected the bot token"),
                              (409, "Another program is using this bot"), (429, "Telegram is limiting"),
                              (500, "Telegram could not be reached"), (400, "Telegram refused")):
            with self.subTest(status):
                self.telegram.refuse = {"getUpdates": status}
                self.assertIsNone(self.check())
                self.assertEqual((self.row()["status"], self.row()["error"][:len(start)]), ("attention", start))
                self.assertEqual(self.state()["cursor"], cursor)
                self.telegram.refuse = {}
                self.assertEqual(self.check(), 0)
                self.assertEqual((self.row()["status"], self.row()["error"]), ("connected", None))
        self.telegram.webhooks[BOT_ID] = "https://other.example.com/hook"
        self.assertIsNone(self.check())
        self.assertEqual(self.row()["status"], "attention")

    def test_an_unreachable_telegram_and_a_malformed_answer_are_recorded_once(self):
        self.live()
        with patch.object(self.adapter, "api_url", "http://127.0.0.1:9"), \
                patch.object(self.services.channels, "record", wraps=self.services.channels.record) as record:
            self.assertEqual((self.check(), self.check()), (None, None))
        self.assertEqual(record.call_count, 1, "the same error is not written on every check")
        self.assertEqual(self.row()["error"], "Telegram could not be reached. Try again.")
        for answer in ({"not": "a list"}, [{"message": {}}], ["x"], None):
            with patch.object(self.telegram, "updates", return_value=answer):
                self.assertIsNone(self.check(), answer)

    def test_malformed_messages_are_skipped(self):
        self.live()
        for broken in ("text", {}, {"chat": 1}, {"chat": {"type": "private", "id": "x"}, "from": {"id": 1}, "text": "Hi", "message_id": 1, "date": 1}):
            self.telegram.deliver()["message"] = broken
        self.telegram.deliver()
        self.assertEqual(self.check(), 1)

    def test_a_person_who_blocked_the_bot_fails_only_that_reply(self):
        self.live()
        for status, reason in ((403, "This person can no longer be messaged on Telegram."), (400, "Telegram did not accept this reply.")):
            self.telegram.refuse = {"sendMessage": status}
            self.telegram.deliver()
            self.check()
            self.deliver_all()
            self.assertEqual((self.statuses()[-1], self.row()["status"], self.row()["error"]), (("failed", reason), "connected", None))
        self.telegram.refuse = {"sendMessage": 401}
        self.telegram.deliver()
        self.check()
        self.deliver_all()
        self.assertEqual((self.statuses()[-1][0], self.row()["status"], self.count("visitor_exchanges")), ("failed", "attention", 3))
        restart_worker(self.deliveries, self.org_id)
        self.assertEqual(len(self.sent()), 3, "a failed reply is never sent again")

    def test_switching_off_while_the_answer_is_written_sends_nothing(self):
        self.live()
        self.telegram.deliver()
        self.check()
        answer = self.services.visitors.answer

        def off(*args, **kwargs):
            result = answer(*args, **kwargs)
            self.client.patch(self.channel_url("telegram"), json={"enabled": False})
            return result

        with patch.object(self.services.visitors, "answer", off):
            self.deliver_all()
        self.assertEqual((self.sent(), self.statuses()[0][0]), ([], "failed"))


class IsolationTests(TelegramCase):
    def test_each_organization_answers_its_own_people_with_its_own_bot_and_version(self):
        other = self.create_org("Globex")
        self.live(users=["@ann_lee"])
        self.live(other, token=OTHER_TOKEN, users=[str(BOB)])
        self.telegram.deliver(user=ANN)
        self.telegram.deliver(user=BOB, username=None)
        self.telegram.deliver(user=BOB, username=None, bot=OTHER_ID)
        self.telegram.deliver(user=ANN, bot=OTHER_ID)
        self.assertEqual((self.check(), self.check(other)), (1, 1))
        self.assertEqual((self.count("channel_deliveries"), self.count("channel_deliveries", other)), (1, 1))
        self.deliver_all()
        self.deliver_all(other)
        self.assertEqual(([m["chat_id"] for m in self.sent()], [m["chat_id"] for m in self.sent(OTHER_TOKEN)]), ([ANN], [BOB]))
        self.assertEqual((self.count("visitor_exchanges"), self.count("visitor_exchanges", other)), (1, 1))
        mine = self.channel_id("telegram")
        self.assertEqual(self.check(other, mine), 0, "a channel is not read through another organization")
        for method, path, body in (("post", "/test", {}), ("put", "/credentials", {"bot_token": TOKEN}), ("patch", "", {"enabled": False}),
                                   ("delete", "", None)):
            options = {} if body is None else {"json": body}
            self.assertEqual(getattr(self.client, method)(f"{self.base_of(other)}/channels/{mine}{path}", **options).status_code, 404)

    def test_the_same_bot_in_two_organizations_is_not_revealed(self):
        other = self.create_org("Globex")
        self.connect()
        self.assertEqual(self.post(other).status_code, 201)


class SecretTests(TelegramCase):
    def test_the_token_is_in_no_log_answer_or_row_but_the_encrypted_secret(self):
        records, handler = [], logging.Handler()
        handler.emit = lambda record: records.append(record.getMessage() + str(record.exc_info))
        root, level = logging.getLogger(), logging.getLogger().level
        root.addHandler(handler)
        root.setLevel(logging.DEBUG)
        self.addCleanup(lambda: (root.removeHandler(handler), root.setLevel(level)))
        self.live()
        answers = []
        for status in (200, 400, 401, 403, 409, 429, 500):
            self.telegram.refuse = {} if status == 200 else dict.fromkeys(("getMe", "sendMessage", "sendChatAction"), status)
            self.telegram.deliver()
            self.check()
            self.deliver_all()
            answers.append(self.client.post(f"{self.channel_url('telegram')}/test").text + json.dumps(self.row()))
        with patch.object(self.adapter, "api_url", "http://127.0.0.1:9"):
            self.check()
            answers.append(self.client.post(f"{self.channel_url('telegram')}/test").text)
        tables = inspect(self.engine).get_table_names()
        stored = "".join(str(self.query(f'select * from "{table}"')) for table in tables)
        for place in ("\n".join(records), "".join(answers), stored, json.dumps(self.provider.requests)):
            self.assertNotIn(SENTINEL, place)
            self.assertNotIn("private-provider-text", place)
        self.assertTrue(self.telegram.calls("sendMessage", TOKEN))


class PollingTests(TelegramCase):
    def run_poller(self, until, **options):
        stopped = Event()
        thread = Thread(target=poll_chats, args=(self.services, stopped, 0.02), kwargs=options)
        thread.start()
        try:
            deadline = time.monotonic() + 30
            while not until() and time.monotonic() < deadline:
                time.sleep(0.02)
        finally:
            stopped.set()
            thread.join(20)
        self.assertFalse(thread.is_alive())
        self.assertTrue(until())

    def test_the_worker_reads_each_enabled_bot_until_it_stops(self):
        self.live()
        self.telegram.deliver()
        self.run_poller(lambda: self.count("channel_deliveries") == 1)
        self.assertEqual(self.publish_delivery.call_count, 1)

    def test_a_channel_has_one_check_at_a_time_and_a_failed_one_waits_while_others_go_on(self):
        lock, running, most, calls = Lock(), {}, [], {"slow": 0, "broken": 0, "unread": 0, "fine": 0}

        def check(org_id, channel_id):
            with lock:
                running[channel_id] = running.get(channel_id, 0) + 1
                most.append(running[channel_id])
                calls[channel_id] += 1
            try:
                if channel_id == "slow":
                    time.sleep(0.3)
                if channel_id == "broken":
                    raise RuntimeError("private-chat-sentinel")
                return None if channel_id == "unread" else 0
            finally:
                with lock:
                    running[channel_id] -= 1

        channels = self.services.channels
        with patch.object(channels, "polled", lambda kind: [(self.org_id, name) for name in calls]), \
                patch.object(channels, "check", check), self.assertLogs(level=logging.WARNING) as logs:
            self.run_poller(lambda: calls["fine"] >= 10 and calls["slow"] >= 2)
        self.assertEqual((max(most), calls["broken"], calls["unread"]), (1, 1, 1))
        self.assertNotIn("private-chat-sentinel", "\n".join(logs.output))
        with patch.object(channels, "polled", lambda kind: [(self.org_id, "unread")]), patch.object(channels, "check", check):
            self.run_poller(lambda: calls["unread"] >= 3, retry=0.05)

    def test_a_database_failure_does_not_end_the_loop(self):
        real, rounds = self.services.channels.polled, []

        def polled(kind):
            rounds.append(kind)
            if len(rounds) == 1:
                raise RuntimeError("private-database-sentinel")
            return real(kind)

        with patch.object(self.services.channels, "polled", polled), self.assertLogs(level=logging.WARNING) as logs:
            self.run_poller(lambda: len(rounds) > 2)
        self.assertNotIn("private-database-sentinel", "\n".join(logs.output))


class TypingTests(TelegramCase):
    def setUp(self):
        super().setUp()
        self.enterContext(patch.object(self.adapter, "typing_seconds", 0.05))
        self.live()
        self.telegram.deliver(is_topic_message=True, message_thread_id=9)
        self.check()

    def answer_after(self, seconds, error=None):
        answer = self.services.visitors.answer

        def slow(*args, **kwargs):
            time.sleep(seconds)
            if error:
                raise error
            return answer(*args, **kwargs)

        with patch.object(self.services.visitors, "answer", slow):
            self.deliver_all()

    def test_typing_is_shown_while_the_answer_is_written_and_never_after_the_reply(self):
        self.answer_after(1)
        methods = [method for _, method, _ in self.telegram.requests]
        self.assertGreaterEqual(methods.count("sendChatAction"), 3)
        self.assertEqual(methods[-1], "sendMessage")
        self.assertEqual(self.telegram.calls("sendChatAction")[0], {"chat_id": ANN, "message_thread_id": 9, "action": "typing"})

    def test_typing_that_fails_changes_nothing(self):
        self.telegram.refuse = {"sendChatAction": 429}
        self.answer_after(0.3)
        self.assertEqual((len(self.sent()), self.statuses(), self.row()["status"]), (1, [("sent", None)], "connected"))

    def test_a_failed_answer_ends_typing(self):
        self.answer_after(0.2, RuntimeError("private-answer-sentinel"))
        shown = len(self.telegram.calls("sendChatAction"))
        time.sleep(0.3)
        self.assertEqual((len(self.telegram.calls("sendChatAction")), self.sent(), self.statuses()[0][0]), (shown, [], "failed"))


def test_a_reply_is_split_at_natural_breaks_without_losing_or_cutting_a_character():
    assert split("Short.", MAX_REPLY_UNITS) == ["Short."] and split("", MAX_REPLY_UNITS) == []
    for text in ("a" * 9000, "😀" * 5000, "word " * 3000, ("Line of text\n" * 100 + "\n") * 9, "x" + "😀" * 4500):
        parts = split(text, MAX_REPLY_UNITS)
        assert "".join(parts) == text and max(map(units, parts)) <= MAX_REPLY_UNITS
    assert split("a" * 3000 + "\n\n" + "b" * 3000, MAX_REPLY_UNITS) == ["a" * 3000 + "\n\n", "b" * 3000]
    assert split("a" * 3990 + "\n" * 3000, MAX_REPLY_UNITS) == ["a" * 3990 + "\n" * 10], "a part of only blank lines is not sent"


def test_the_migration_adds_the_kind_and_refuses_to_drop_it_while_used():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0012")
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t');
                insert into channels (id,org_id,kind,name,enabled,config,secret,state,updated_at)
                values ('g','a','gmail','Mail',true,'{"address":"a@b.c"}','cipher','{"cursor":1}','t')
            """)
            before = db.exec_driver_sql("select * from channels").all()
        for revision in ("pg_0013", "pg_0012", "pg_0013"):
            migrate_to(engine, revision, downgrade=revision == "pg_0012")
            with engine.connect() as db:
                assert db.exec_driver_sql("select * from channels").all() == before
        with engine.begin() as db:
            db.exec_driver_sql("""insert into channels (id,org_id,kind,name,enabled,config,state,updated_at)
                                  values ('t','a','telegram','Bot',false,'{}','{}','t')""")
        with pytest.raises(RuntimeError, match="Telegram"):
            migrate_to(engine, "pg_0012", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("select count(*) from channels where kind='telegram'").scalar() == 1
