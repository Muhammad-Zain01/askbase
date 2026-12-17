"""Slack end to end through the API and the delivery worker, with signed requests and a local Web API."""
import json
import logging
import time
from unittest.mock import patch

from app.channels.slack import TOLERANCE_SECONDS, SlackAdapter, sign
from slack_fixture import (
    ALLOWED, BOT_TOKEN, BOT_USER, SECOND, SIGNING_SECRET, STRANGER, FakeSlack, callback, direct_message, mention, signed, verification,
)
from test_assistant import AssistantCase

USERS = [ALLOWED, SECOND]


class SlackCase(AssistantCase):
    def setUp(self):
        super().setUp()
        self.slack = self.enterContext(FakeSlack())
        self.enterContext(patch.object(self.services.channels.adapters["slack"], "api_url", self.slack.url))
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

    def channel_id(self, org_id=None):
        return self.query("select id from channels where org_id = %s and kind = 'slack'", org_id or self.org_id)[0][0]

    def connect(self, org_id=None, *, token=BOT_TOKEN, secret=SIGNING_SECRET, users=USERS):
        response = self.client.post(self.channel_url("slack", org_id), json={
            "bot_token": token, "signing_secret": secret, "allowed_users": users})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def live(self, org_id=None):
        """Slack connected, a release published, and the channel on."""
        self.go_live(org_id)
        self.connect(org_id)
        response = self.client.patch(self.channel_url("slack", org_id), json={"enabled": True})
        self.assertEqual(response.status_code, 200, response.text)

    def post(self, body: bytes, headers=None, channel_id=None):
        return self.client.post(f"/api/v1/channels/{channel_id or self.channel_id()}/webhook", content=body,
                                headers=signed(body) if headers is None else headers)

    def event(self, event, event_id="Ev0001", **options):
        body = callback(event, event_id)
        return self.post(body, signed(body, **options))

    def deliver_all(self):
        for (delivery_id,) in self.query("select id from channel_deliveries where org_id = %s and status = 'queued' "
                                         "order by created_at", self.org_id):
            self.deliveries.execute(self.org_id, delivery_id)


class SlackSetupTests(SlackCase):
    def test_slack_is_listed_before_it_is_connected_and_connecting_stores_both_secrets_encrypted(self):
        listed = {item["kind"]: item for item in self.client.get(f"{self.base}/channels").json()}
        self.assertEqual((listed["slack"]["status"], listed["slack"]["enabled"], listed["slack"]["webhook_url"]),
                         ("setup", False, None))
        self.assertEqual(listed["slack"]["config"], {"allowed_users": []})
        created = self.connect()
        self.assertEqual((created["status"], created["enabled"], created["config"]), ("off", False, {"allowed_users": USERS}))
        self.assertNotIn("secret", created)
        for sentinel in (BOT_TOKEN, SIGNING_SECRET):
            self.assertNotIn(sentinel, json.dumps(self.client.get(f"{self.base}/channels").json()))
            stored = self.query("select secret from channels where kind = 'slack'")[0][0]
            self.assertNotIn(sentinel, stored)
        self.assertEqual(self.client.post(self.channel_url("slack"), json={
            "bot_token": BOT_TOKEN, "signing_secret": SIGNING_SECRET}).status_code, 409)

    def test_the_webhook_url_comes_from_the_public_url_and_is_absent_without_one(self):
        self.connect()
        slack = lambda: next(i for i in self.client.get(f"{self.base}/channels").json() if i["kind"] == "slack")
        self.assertIsNone(slack()["webhook_url"])
        with patch.object(self.services.channels, "public_url", "https://askbase.example.com"):
            self.assertEqual(slack()["webhook_url"], f"https://askbase.example.com/api/v1/channels/{self.channel_id()}/webhook")

    def test_bad_credentials_and_users_are_refused_and_create_nothing(self):
        for change in ({"bot_token": "not-a-bot-token"}, {"bot_token": "xoxb-has space"}, {"bot_token": ""},
                       {"signing_secret": ""}, {"signing_secret": "has space"}, {"allowed_users": ["u1"]},
                       {"allowed_users": ["someone@example.com"]}, {"allowed_users": [f"U{n:08d}" for n in range(51)]},
                       {"extra": 1}):
            with self.subTest(change=change):
                body = {"bot_token": BOT_TOKEN, "signing_secret": SIGNING_SECRET, "allowed_users": USERS, **change}
                self.assertEqual(self.client.post(self.channel_url("slack"), json=body).status_code, 422)
        self.assertEqual(self.count("channels"), 2)

    def test_the_row_cannot_be_enabled_with_an_empty_allow_list_or_emptied_while_on(self):
        self.go_live()
        self.assertEqual(self.client.patch(self.channel_url("slack"), json={"enabled": True}).status_code, 404,
                         "nothing to turn on before Slack is connected")
        self.connect(users=[])
        refused = self.client.patch(self.channel_url("slack"), json={"enabled": True})
        self.assertEqual(refused.status_code, 422)
        self.assertIn("allowed Slack user", refused.json()["detail"])
        both = self.client.patch(self.channel_url("slack"), json={"enabled": True, "config": {"allowed_users": [ALLOWED]}})
        self.assertEqual((both.status_code, both.json()["enabled"]), (200, True))
        emptied = self.client.patch(self.channel_url("slack"), json={"config": {"allowed_users": []}})
        self.assertEqual(emptied.status_code, 422)
        self.assertEqual(self.client.patch(self.channel_url("slack"), json={"enabled": False}).json()["status"], "off")
        self.assertEqual(self.client.patch(self.channel_url("slack"), json={"config": {"allowed_users": []}}).status_code, 200)

    def test_disconnecting_deletes_the_row_and_secrets_but_history_keeps_its_channel(self):
        self.live()
        self.event(direct_message())
        self.deliver_all()
        self.assertEqual(self.client.delete(self.channel_url("slack")).status_code, 204)
        self.assertEqual(self.count("channels"), 2)
        self.assertEqual(self.client.get(f"{self.base}/channels").json()[2]["status"], "setup")
        self.assertEqual(self.query("select channel, sender from visitor_exchanges")[0], ("slack", ALLOWED))
        self.assertEqual(self.client.delete(self.channel_url("slack")).status_code, 404)
        self.assertEqual(self.client.delete(self.channel_url("web")).status_code, 405, "only a connected channel can be removed")

    def test_only_signed_in_admins_manage_slack(self):
        self.client.cookies.clear()
        for method, path in (("post", "slack"), ("delete", "slack"), ("post", "slack/test")):
            response = getattr(self.client, method)(self.channel_url("slack").replace("/slack", "/" + path),
                                                    **({"json": {}} if method == "post" else {}))
            self.assertEqual(response.status_code, 401, path)

    def test_two_organizations_keep_their_own_slack_credentials_and_users(self):
        other = self.create_org("Globex")
        self.go_live(other)
        self.connect(users=[ALLOWED])
        self.connect(other, token="xoxb-globex-private", secret="globexsecret", users=[STRANGER])
        self.assertNotEqual(self.channel_id(), self.channel_id(other))
        self.assertEqual(self.client.delete(self.channel_url("slack", other)).status_code, 204)
        self.assertEqual(self.count("channels"), 3)
        self.assertEqual(self.client.get(f"{self.base}/channels").json()[2]["config"], {"allowed_users": [ALLOWED]})
        self.assertEqual(self.client.get(f"{self.base_of(other)}/channels").json()[2]["status"], "setup")


class WebhookTests(SlackCase):
    def test_a_signed_url_verification_echoes_the_challenge_even_before_the_channel_is_on(self):
        self.connect()
        body = verification()
        response = self.post(body)
        self.assertEqual((response.status_code, response.json()), (200, {"challenge": json.loads(body)["challenge"]}))
        self.assertEqual(self.count("channel_deliveries"), 0)

    def test_the_documented_signature_example_verifies(self):
        # The worked example from Slack's request-signing documentation.
        body = (b"token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V"
                b"&channel_name=foobar&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect"
                b"&text=&response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN"
                b"&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c")
        self.assertEqual(sign("8f742231b10e8888abcd99yyyzzz85a5", "1531420618", body),
                         "v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503")

    def test_a_wrong_signature_a_stale_timestamp_or_missing_headers_return_401_and_write_nothing(self):
        self.live()
        body = callback(direct_message())
        stale = signed(body, at=time.time() - TOLERANCE_SECONDS - 5)
        early = signed(body, at=time.time() + TOLERANCE_SECONDS + 5)
        cases = {"wrong secret": signed(body, secret="another-secret"), "stale": stale, "future": early,
                 "no headers": {}, "bad timestamp": {**signed(body), "X-Slack-Request-Timestamp": "soon"},
                 "tampered": signed(b"{}")}
        for name, headers in cases.items():
            with self.subTest(name):
                response = self.post(body, headers)
                self.assertEqual((response.status_code, response.json()["detail"]),
                                 (401, "The Slack signature could not be verified."))
        self.assertEqual((self.count("channel_deliveries"), self.publish_delivery.call_count, self.model_calls()), (0, 0, []))
        self.assertEqual(self.post(verification(), signed(verification(), secret="another-secret")).status_code, 401)

    def test_a_signed_body_that_is_not_json_is_a_bad_request(self):
        self.connect()
        self.assertEqual(self.post(b"not json").status_code, 400)
        self.assertEqual(self.post(b"[]").status_code, 400)
        self.assertEqual(self.post(b'{"type": "url_verification"}').status_code, 400)

    def test_unknown_channels_and_other_kinds_are_not_found(self):
        self.connect()
        web_id = self.query("select id from channels where org_id = %s and kind = 'web'", self.org_id)[0][0]
        for channel_id in ("nothing", web_id):
            self.assertEqual(self.post(verification(), channel_id=channel_id).status_code, 404)
        self.assertEqual(self.post(b"x" * (256 * 1024 + 1)).status_code, 413)

    def test_the_other_organizations_secret_does_not_verify(self):
        other = self.create_org("Globex")
        self.connect()
        self.connect(other, secret="globexsecret")
        body = verification()
        self.assertEqual(self.post(body, signed(body, secret="globexsecret")).status_code, 401)
        self.assertEqual(self.post(body, signed(body, secret="globexsecret"), channel_id=self.channel_id(other)).status_code, 200)


class ConversationTests(SlackCase):
    def setUp(self):
        super().setUp()
        self.live()

    def test_a_direct_message_is_acknowledged_fast_and_answered_in_the_same_conversation(self):
        response = self.event(direct_message())
        self.assertEqual((response.status_code, response.json()), (200, {}))
        self.assertEqual((self.model_calls(), self.slack.posts()), ([], []), "the webhook only queues")
        self.assertEqual(self.publish_delivery.call_count, 1)
        self.deliver_all()
        post, = self.slack.posts()
        self.assertEqual((post["channel"], "thread_ts" in post), ("D0001", False))
        self.assertTrue(post["text"])
        token = self.slack.requests[-1][1]
        self.assertEqual(token, BOT_TOKEN)
        self.assertEqual(self.query("select channel, sender, question from visitor_exchanges"),
                         [("slack", ALLOWED, "How long are returns accepted?")])

    def test_a_mention_is_answered_in_its_thread_without_the_mention_in_the_question(self):
        self.event(mention(ts="1700000000.000200"))
        self.deliver_all()
        post, = self.slack.posts()
        self.assertEqual((post["channel"], post["thread_ts"]), ("C0001", "1700000000.000200"))
        self.assertEqual(self.model_calls()[0]["messages"][-1]["content"], "How long are returns accepted?")

    def test_a_follow_up_continues_from_the_thread_and_another_thread_is_independent(self):
        self.event(mention("How long are returns accepted?", ts="1700000000.000200"), "Ev1")
        self.event(mention("And refunds?", ts="1700000005.000300", thread_ts="1700000000.000200"), "Ev2")
        self.event(mention("Something else?", ts="1700000009.000400"), "Ev3")
        self.deliver_all()
        self.assertEqual([(p["thread_ts"]) for p in self.slack.posts()],
                         ["1700000000.000200", "1700000000.000200", "1700000009.000400"])
        rows = {q: (id_, conv, prev) for id_, conv, prev, q in self.query(
            "select id, conversation_id, previous_exchange_id, question from visitor_exchanges")}
        first, follow, other = rows["How long are returns accepted?"], rows["And refunds?"], rows["Something else?"]
        self.assertEqual((follow[2], follow[1]), (first[0], first[1]))
        self.assertEqual((other[2], other[1] != first[1]), (None, True))
        history = [m["content"] for m in self.model_calls()[1]["messages"]]
        self.assertIn("How long are returns accepted?", history)

    def test_a_direct_message_conversation_continues_across_messages(self):
        self.event(direct_message("How long are returns accepted?", ts="1700000000.000100"), "Ev1")
        self.event(direct_message("And refunds?", ts="1700000050.000100"), "Ev2")
        self.deliver_all()
        previous = self.query("select question, previous_exchange_id is not null from visitor_exchanges order by created_at")
        self.assertEqual(previous, [("How long are returns accepted?", False), ("And refunds?", True)])

    def test_slack_retries_produce_one_answer(self):
        body = callback(direct_message(), "EvRetry")
        for retry in (None, 1, 2):
            response = self.post(body, signed(body, retry=retry))
            self.assertEqual(response.status_code, 200)
        self.assertEqual((self.count("channel_deliveries"), self.publish_delivery.call_count), (1, 1))
        self.deliver_all()
        self.assertEqual((len(self.slack.posts()), self.count("visitor_exchanges"), len(self.model_calls())), (1, 1, 1))

    def test_bot_self_edited_foreign_and_other_messages_are_ignored_without_a_model_call(self):
        ignored = {
            "bot": direct_message(bot_id="B77", user=ALLOWED),
            "self": direct_message(user=BOT_USER),
            "bot subtype": direct_message(subtype="bot_message"),
            "edited": direct_message(subtype="message_changed"),
            "not allowed": direct_message(user=STRANGER),
            "not a member id": direct_message(user="USLACKBOT"),
            "channel chatter": {**direct_message(), "channel_type": "channel", "channel": "C0001"},
            "self mention": mention(user=BOT_USER),
            "mention by stranger": mention(user=STRANGER),
            "no text": direct_message(" "),
            "other event": {"type": "reaction_added", "user": ALLOWED, "reaction": "x"},
        }
        for number, (name, event) in enumerate(ignored.items()):
            with self.subTest(name):
                self.assertEqual(self.event(event, f"EvIgnored{number}").status_code, 200)
        self.assertEqual((self.count("channel_deliveries"), self.publish_delivery.call_count), (0, 0))
        self.assertEqual((self.model_calls(), self.slack.posts(), self.count("visitor_exchanges")), ([], [], 0))

    def test_a_turned_off_channel_ignores_events(self):
        self.client.patch(self.channel_url("slack"), json={"enabled": False})
        self.assertEqual(self.event(direct_message()).status_code, 200)
        self.assertEqual((self.count("channel_deliveries"), self.model_calls()), (0, []))

    def test_each_organization_answers_its_own_senders_with_its_own_credentials(self):
        other = self.create_org("Globex")
        self.go_live(other)
        self.connect(other, token="xoxb-globex-private", secret="globexsecret", users=[STRANGER])
        self.client.patch(self.channel_url("slack", other), json={"enabled": True})
        self.slack.valid.add("xoxb-globex-private")
        # U9 is allowed in Globex only, and U1 in Acme only.
        self.assertEqual(self.event(direct_message(user=STRANGER), "EvA").status_code, 200)
        body = callback(direct_message(user=ALLOWED), "EvB")
        self.post(body, signed(body, secret="globexsecret"), channel_id=self.channel_id(other))
        self.assertEqual((self.count("channel_deliveries"), self.count("channel_deliveries", other)), (0, 0))
        body = callback(direct_message(user=STRANGER), "EvC")
        self.post(body, signed(body, secret="globexsecret"), channel_id=self.channel_id(other))
        self.assertEqual(self.event(direct_message(user=ALLOWED), "EvC").status_code, 200)
        self.assertEqual((self.count("channel_deliveries"), self.count("channel_deliveries", other)), (1, 1))
        for org_id in (self.org_id, other):
            for (delivery_id,) in self.query("select id from channel_deliveries where org_id = %s", org_id):
                self.deliveries.execute(org_id, delivery_id)
        self.assertEqual([token for path, token, _ in self.slack.requests if path.endswith("chat.postMessage")],
                         [BOT_TOKEN, "xoxb-globex-private"])


class ConnectionTests(SlackCase):
    def test_test_connection_reports_the_bot_identity(self):
        self.connect()
        response = self.client.post(f"{self.channel_url('slack')}/test")
        self.assertEqual((response.status_code, response.json()), (200, {"team": "Acme Workspace", "bot": "askbase"}))
        self.assertEqual(self.slack.requests[-1][:2], ("/api/auth.test", BOT_TOKEN))

    def test_a_revoked_token_marks_the_row_attention_without_deleting_it_and_a_good_test_clears_it(self):
        self.go_live()
        self.connect()
        self.client.patch(self.channel_url("slack"), json={"enabled": True})
        self.slack.valid.clear()
        failed = self.client.post(f"{self.channel_url('slack')}/test")
        self.assertEqual(failed.status_code, 502)
        self.assertEqual(failed.json()["detail"], "Slack rejected the bot token. Connect Slack again with a valid token.")
        row = next(i for i in self.client.get(f"{self.base}/channels").json() if i["kind"] == "slack")
        self.assertEqual((row["status"], row["enabled"], row["error"]), ("attention", True, failed.json()["detail"]))
        self.assertNotIn(BOT_TOKEN, failed.text)
        self.slack.valid.add(BOT_TOKEN)
        self.assertEqual(self.client.post(f"{self.channel_url('slack')}/test").status_code, 200)
        row = next(i for i in self.client.get(f"{self.base}/channels").json() if i["kind"] == "slack")
        self.assertEqual((row["status"], row["error"]), ("connected", None))

    def test_testing_before_connecting_is_not_found_and_other_organizations_are_untouched(self):
        self.assertEqual(self.client.post(f"{self.channel_url('slack')}/test").status_code, 404)
        other = self.create_org("Globex")
        self.connect(other, token="xoxb-globex-private")
        self.assertEqual(self.client.post(f"{self.channel_url('slack')}/test").status_code, 404)
        self.slack.valid.add("xoxb-globex-private")
        self.assertEqual(self.client.post(f"{self.channel_url('slack', other)}/test").status_code, 200)
        self.assertEqual(self.slack.requests[-1][1], "xoxb-globex-private")

    def test_an_unreachable_slack_is_a_safe_error_and_a_refused_reply_fails_the_delivery_safely(self):
        self.go_live()
        self.connect()
        self.client.patch(self.channel_url("slack"), json={"enabled": True})
        self.slack.refuse = "channel_not_found"
        self.event(direct_message())
        with self.assertLogs(level=logging.WARNING) as logs:
            self.deliver_all()
        status, reason = self.query("select status, reason from channel_deliveries")[0]
        self.assertEqual((status, reason), ("failed", "The assistant is not in that Slack conversation."))
        for sentinel in (BOT_TOKEN, SIGNING_SECRET):
            self.assertNotIn(sentinel, "\n".join(logs.output))
            self.assertNotIn(sentinel, reason)
        row = next(i for i in self.client.get(f"{self.base}/channels").json() if i["kind"] == "slack")
        self.assertEqual(row["status"], "attention")
        self.slack.refuse = None
        self.event(direct_message(ts="1700000100.000100"), "Ev2")
        self.deliver_all()
        self.assertEqual(self.query("select status from channel_deliveries order by created_at"), [("failed",), ("sent",)])
        row = next(i for i in self.client.get(f"{self.base}/channels").json() if i["kind"] == "slack")
        self.assertEqual(row["status"], "connected")
        with patch.object(self.services.channels.adapters["slack"], "api_url", "http://127.0.0.1:9/api"):
            failure = self.client.post(f"{self.channel_url('slack')}/test")
        self.assertEqual((failure.status_code, failure.json()["detail"]), (502, "Slack could not be reached. Try again."))


class AdapterTests(SlackCase):
    def test_the_adapter_defaults_to_slacks_api_and_the_real_clock(self):
        adapter = SlackAdapter()
        self.assertEqual(adapter.api_url, "https://slack.com/api")
        self.assertEqual(self.services.channel_deliveries.adapters["slack"].__class__, SlackAdapter)
        self.assertIs(self.services.channels.adapters, self.services.channel_deliveries.adapters)
