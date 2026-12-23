"""Gmail end to end through the API, the mailbox check and the delivery worker, against a local IMAP and SMTP server."""
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier, Event, Lock, Thread
from unittest.mock import patch

import pytest
from sqlalchemy import inspect

from app.channels.adapter import PolledAdapter, WebhookAdapter
from app.channels.gmail import MAX_MESSAGES, GmailAdapter, parse, question_of
from app.tools.prompts import CHANNEL_FORMATTING, NO_SOURCE_LIST, SOURCE_LIST
from app.workers.worker import poll_mailboxes
from channel_fixture import restart_worker
from gmail_fixture import ANN, APP_PASSWORD, BOB, BOT, GOOD, STRANGER, FakeGmail, email
from postgres import migrate_to, test_schema as isolated_schema
from test_assistant import AssistantCase

OTHER_BOT = "other.bot@gmail.com"
OTHER_PASSWORD = "qrstuvwxyzabcdef"
DEFAULT_SENDERS = [ANN]


class GmailCase(AssistantCase):
    def setUp(self):
        super().setUp()
        self.mail = self.enterContext(FakeGmail())
        adapter = self.services.channels.adapters["gmail"]
        for name, value in (("imap_host", "127.0.0.1"), ("imap_port", self.mail.imap_port), ("smtp_host", "127.0.0.1"),
                            ("smtp_port", self.mail.smtp_port), ("context", self.mail.adapter().context), ("timeout", 5)):
            self.enterContext(patch.object(adapter, name, value))
        self.adapter = adapter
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

    def connect(self, org_id=None, *, address=BOT, password=APP_PASSWORD, users=None, name="Gmail"):
        response = self.client.post(f"{self.base_of(org_id or self.org_id)}/channels/gmail", json={
            "name": name, "address": address, "app_password": password, "allowed_users": DEFAULT_SENDERS if users is None else users})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def live(self, org_id=None, **options):
        """A version published, Gmail connected and on."""
        self.go_live(org_id)
        self.connect(org_id, **options)
        response = self.client.patch(self.channel_url("gmail", org_id), json={"enabled": True})
        self.assertEqual(response.status_code, 200, response.text)

    def check(self, org_id=None, channel_id=None):
        org_id = org_id or self.org_id
        return self.services.channels.check(org_id, channel_id or self.channel_id("gmail", org_id) or "removed")

    def deliver_all(self, org_id=None):
        for (delivery_id,) in self.query("select id from channel_deliveries where org_id = %s and status = 'queued' "
                                         "order by created_at", org_id or self.org_id):
            self.deliveries.execute(org_id or self.org_id, delivery_id)

    def row(self, org_id=None):
        channels = self.client.get(f"{self.base_of(org_id or self.org_id)}/channels").json()
        return next(item for item in channels if item["kind"] == "gmail")

    def state(self, org_id=None):
        return self.query("select state from channels where org_id = %s and kind = 'gmail'", org_id or self.org_id)[0][0]

    def nothing_happened(self):
        self.assertEqual((self.count("channel_deliveries"), self.count("visitor_exchanges"), self.model_calls(),
                          self.publish_delivery.call_count, self.mail.sent), (0, 0, [], 0, []))


class SetupTests(GmailCase):
    def test_password_rotation_preserves_the_mailbox_and_cursor(self):
        self.live()
        url = self.channel_url("gmail") + "/credentials"
        cursor = self.state()["cursor"]
        self.mail.deliver()
        body = {"app_password": OTHER_PASSWORD}
        self.assertEqual(self.client.put(url, json=body).status_code, 502)
        self.mail.accounts[BOT] = OTHER_PASSWORD
        result = self.client.put(url, json=body)
        self.assertEqual(result.status_code, 200)
        self.assertNotIn(OTHER_PASSWORD, result.text)
        self.assertEqual(self.state()["cursor"], cursor)
        self.assertEqual(self.check(), 1)
        self.assertEqual(self.client.put(url, json={**body, "address": OTHER_BOT}).status_code, 422)

    def test_gmail_is_listed_only_once_connected_and_the_password_is_stored_encrypted_and_never_returned(self):
        self.assertNotIn("gmail", [item["kind"] for item in self.client.get(f"{self.base}/channels").json()])
        self.mail.accounts[BOT] = "abcdefghijklmnop"
        created = self.connect(password="abcd efgh ijkl mnop", users=["ANN@example.com", "@Example.org", "ann@example.com"])
        self.assertEqual((created["status"], created["enabled"], created["webhook_url"]), ("off", False, None))
        self.assertEqual(created["config"], {"address": BOT, "allowed_users": ["ann@example.com", "@example.org"]})
        self.assertNotIn("secret", created)
        listed = json.dumps(self.client.get(f"{self.base}/channels").json())
        stored = self.query("select secret from channels where kind = 'gmail'")[0][0]
        for sentinel in ("abcdefghijklmnop", "abcd efgh"):
            self.assertNotIn(sentinel, listed)
            self.assertNotIn(sentinel, stored)
        self.assertNotIn(BOT, stored)
        self.assertEqual(self.services.channels.credentials(self.org_id, self.channel_id("gmail")),
                         {"address": BOT, "app_password": "abcdefghijklmnop"})
        self.assertEqual(sorted({kind for kind, _, _ in self.mail.logins}), ["imap", "smtp"], "both logins were checked")
        self.assertEqual(self.state()["cursor"], {"uidvalidity": 1000, "last_uid": 0})
        again = {"address": BOT, "app_password": APP_PASSWORD}
        self.assertEqual(self.client.post(f"{self.base}/channels/gmail", json={**again, "name": "Gmail"}).status_code, 409,
                         "a name is used once in an organization")
        duplicate = self.client.post(f"{self.base}/channels/gmail", json={**again, "name": "Support"})
        self.assertEqual((duplicate.status_code, duplicate.json()["detail"]),
                         (409, "This Gmail address is already connected to another channel."))
        self.assertEqual(self.count("channels"), 3)

    def test_a_wrong_password_in_either_login_is_a_safe_error_and_stores_nothing(self):
        body = {"name": "Gmail", "address": BOT, "app_password": "wrongwrongwrong1", "allowed_users": [ANN]}
        refused = self.client.post(f"{self.base}/channels/gmail", json=body)
        self.assertEqual((refused.status_code, refused.json()["detail"]),
                         (502, "Gmail rejected the address or app password. Check them and connect Gmail again."))
        self.assertNotIn("wrongwrongwrong1", refused.text)
        self.mail.smtp_accounts = {BOT: "something-else-entirely"}
        half = self.client.post(f"{self.base}/channels/gmail", json={**body, "app_password": APP_PASSWORD})
        self.assertEqual((half.status_code, half.json()["detail"][:14]), (502, "Gmail rejected"))
        self.assertEqual(self.count("channels"), 2)

    def test_unreachable_mail_servers_are_a_safe_error(self):
        with patch.object(self.adapter, "imap_port", 9):
            failure = self.client.post(f"{self.base}/channels/gmail", json={"name": "Gmail", "address": BOT,
                                                                                  "app_password": APP_PASSWORD})
        self.assertEqual((failure.status_code, failure.json()["detail"]), (502, "Gmail could not be reached. Try again."))
        self.assertEqual(self.count("channels"), 2)

    def test_bad_input_is_refused_before_any_login(self):
        for change in ({"address": "not-an-address"}, {"address": ""}, {"app_password": ""}, {"app_password": "short"},
                       {"app_password": "é" * 16}, {"allowed_users": ["someone"]}, {"allowed_users": ["U01ALLOWED"]},
                       {"allowed_users": ["a b@example.com"]}, {"allowed_users": [f"u{n}@example.com" for n in range(51)]},
                       {"extra": 1}):
            with self.subTest(change=change):
                body = {"name": "Gmail", "address": BOT, "app_password": APP_PASSWORD, "allowed_users": [ANN], **change}
                self.assertEqual(self.client.post(f"{self.base}/channels/gmail", json=body).status_code, 422)
        self.assertEqual((self.mail.logins, self.count("channels")), ([], 2))

    def test_the_allowed_sender_list_is_optional_and_can_be_emptied_while_on(self):
        self.go_live()
        self.assertEqual(self.client.patch(self.channel_url("gmail"), json={"enabled": True}).status_code, 404)
        self.connect(users=[])
        on = self.client.patch(self.channel_url("gmail"), json={"enabled": True})
        self.assertEqual((on.status_code, on.json()["status"]), (200, "connected"))
        both = self.client.patch(self.channel_url("gmail"), json={"enabled": True, "config": {"allowed_users": [ANN, "@Example.com"]}})
        self.assertEqual((both.status_code, both.json()["config"]["allowed_users"]), (200, [ANN, "@example.com"]))
        self.assertEqual(self.client.patch(self.channel_url("gmail"), json={"config": {"allowed_users": []}}).status_code, 200)
        self.assertEqual(self.client.patch(self.channel_url("gmail"), json={"config": {"allowed_users": ["nope"]}}).status_code, 422)
        self.assertEqual(self.client.patch(self.channel_url("gmail"), json={"enabled": False}).json()["status"], "off")
        self.assertEqual(self.client.patch(self.channel_url("gmail"), json={"config": {"allowed_users": []}}).status_code, 200)

    def test_the_address_belongs_to_the_connection_and_a_settings_change_cannot_move_it(self):
        self.connect()
        changed = self.client.patch(self.channel_url("gmail"), json={"config": {"address": "elsewhere@gmail.com", "allowed_users": [BOB]}})
        self.assertEqual((changed.status_code, changed.json()["config"]), (200, {"address": BOT, "allowed_users": [BOB]}))

    def test_answer_addresses_are_cleaned_checked_and_saved_without_touching_the_other_settings(self):
        self.connect()
        url = self.channel_url("gmail")
        self.assertNotIn("answer_addresses", self.row()["config"], "a channel sets no limit until it is given one")
        saved = self.client.patch(url, json={"config": {"answer_addresses": [" Hi@Example.com", "hi@example.com", BOT]}})
        self.assertEqual((saved.status_code, saved.json()["config"]),
                         (200, {"address": BOT, "allowed_users": [ANN], "answer_addresses": ["hi@example.com", BOT]}))
        senders = self.client.patch(url, json={"config": {"allowed_users": [BOB]}})
        self.assertEqual(senders.json()["config"], {"address": BOT, "allowed_users": [BOB], "answer_addresses": ["hi@example.com", BOT]})
        for bad in (["@example.com"], ["hi"], ["Hi <hi@example.com>"], ["a@example.com\nBcc: b@example.com"],
                    [f"a{n}@example.com" for n in range(21)]):
            self.assertEqual(self.client.patch(url, json={"config": {"answer_addresses": bad}}).status_code, 422, bad)
        self.assertEqual(self.row()["config"], senders.json()["config"])
        self.assertEqual(self.client.patch(url, json={"config": {"answer_addresses": []}}).json()["config"]["answer_addresses"], [])

    def test_test_connection_reports_the_address_and_records_and_clears_attention(self):
        self.go_live()
        self.connect()
        self.client.patch(self.channel_url("gmail"), json={"enabled": True})
        ok = self.client.post(f"{self.channel_url('gmail')}/test")
        self.assertEqual((ok.status_code, ok.json()), (200, {"address": BOT}))
        self.mail.accounts[BOT] = "rotated-password-1"
        failed = self.client.post(f"{self.channel_url('gmail')}/test")
        self.assertEqual(failed.status_code, 502)
        row = self.row()
        self.assertEqual((row["status"], row["error"]), ("attention", failed.json()["detail"]))
        self.assertNotIn(APP_PASSWORD, failed.text + json.dumps(row))
        self.mail.accounts[BOT] = APP_PASSWORD
        self.assertEqual(self.client.post(f"{self.channel_url('gmail')}/test").status_code, 200)
        self.assertEqual((self.row()["status"], self.row()["error"]), ("connected", None))

    def test_disconnecting_deletes_the_row_and_credentials_but_history_keeps_its_channel(self):
        self.live()
        self.mail.deliver()
        self.check()
        self.deliver_all()
        self.assertEqual(self.client.delete(self.channel_url("gmail")).status_code, 204)
        self.assertEqual(self.query("select count(*) from channels where kind = 'gmail'")[0][0], 0)
        self.assertNotIn("gmail", [item["kind"] for item in self.client.get(f"{self.base}/channels").json()])
        self.assertEqual(self.query("select channel_kind, channel_id, sender from visitor_exchanges")[0],
                         ("gmail", None, ANN), "the exchange keeps its kind and no longer points at a channel")
        self.assertEqual(self.client.delete(self.channel_url("gmail")).status_code, 404)
        self.assertEqual(self.client.post(f"{self.channel_url('gmail')}/test").status_code, 404)
        self.assertEqual(self.check(), 0)

    def test_only_signed_in_admins_manage_gmail(self):
        self.client.cookies.clear()
        for method, path in (("post", "gmail"), ("delete", "gmail"), ("post", "gmail/test"), ("patch", "gmail")):
            response = getattr(self.client, method)(f"{self.base}/channels/{path}", **({"json": {}} if method != "delete" else {}))
            self.assertEqual(response.status_code, 401, path)

    def test_a_gmail_channel_has_no_webhook_and_a_mailbox_adapter_only(self):
        self.connect()
        channel_id = self.channel_id("gmail")
        for body in (b"{}", b""):
            self.assertEqual(self.client.post(f"/api/v1/channels/{channel_id}/webhook", content=body).status_code, 404)
        self.assertTrue(isinstance(self.adapter, PolledAdapter) and not isinstance(self.adapter, WebhookAdapter))
        self.assertIsNone(self.row()["webhook_url"])


class CursorTests(GmailCase):
    def test_connecting_does_not_answer_mail_already_in_the_inbox(self):
        self.go_live()
        self.mail.deliver(message_id="<old1@example.com>")
        self.mail.deliver(message_id="<old2@example.com>")
        self.connect()
        self.assertEqual(self.state()["cursor"]["last_uid"], 2)
        self.client.patch(self.channel_url("gmail"), json={"enabled": True})
        self.assertEqual(self.check(), 0)
        self.nothing_happened()
        self.mail.deliver(message_id="<new@example.com>")
        self.assertEqual(self.check(), 1)
        self.assertEqual(self.query("select external_id from channel_deliveries"), [("<new@example.com>",)])
        self.assertEqual(self.state()["cursor"], {"uidvalidity": 1000, "last_uid": 3})

    def test_a_changed_uidvalidity_answers_nothing_older_and_continues_from_the_new_end(self):
        self.live()
        self.mail.deliver(message_id="<a@example.com>")
        self.assertEqual(self.check(), 1)
        self.mail.rebuild()
        self.mail.deliver(message_id="<in-rebuilt-box@example.com>")
        self.assertEqual(self.check(), 0, "the first message of a rebuilt mailbox is older than the check")
        self.assertEqual(self.state()["cursor"], {"uidvalidity": 1001, "last_uid": 1})
        self.mail.deliver(message_id="<b@example.com>")
        self.assertEqual(self.check(), 1)
        self.assertEqual(sorted(r[0] for r in self.query("select external_id from channel_deliveries")),
                         ["<a@example.com>", "<b@example.com>"])

    def test_the_mailbox_is_opened_read_only_and_never_changed(self):
        self.live()
        self.mail.deliver()
        self.check()
        self.assertIn("EXAMINE INBOX", self.mail.commands)
        self.assertEqual(self.mail.mutations(), [])
        self.assertTrue(all("PEEK" in c for c in self.mail.commands if c.startswith("UID FETCH")))

    def test_a_check_answers_at_most_fifty_messages_and_the_rest_wait(self):
        self.live(users=["@example.com"])
        for number in range(MAX_MESSAGES + 5):
            self.mail.deliver(sender=f"person{number}@example.com", message_id=f"<m{number}@example.com>")
        self.assertEqual(self.check(), MAX_MESSAGES)
        self.assertEqual(self.state()["cursor"]["last_uid"], MAX_MESSAGES)
        self.assertEqual(self.check(), 5)
        self.assertEqual(self.check(), 0)
        self.assertEqual(self.count("channel_deliveries"), MAX_MESSAGES + 5)

    def test_a_turned_off_channel_is_not_checked(self):
        self.live()
        self.client.patch(self.channel_url("gmail"), json={"enabled": False})
        self.mail.deliver()
        before = len(self.mail.commands)
        self.assertEqual((self.check(), len(self.mail.commands), self.services.channels.polled("gmail")), (0, before, []))
        self.assertEqual(self.services.channels.polled("slack"), [])


class ConversationTests(GmailCase):
    def setUp(self):
        super().setUp()
        self.live(users=[ANN, "@partner.example"])

    def test_an_allowed_authenticated_sender_gets_one_delivery_one_exchange_and_one_threaded_reply(self):
        self.mail.deliver()
        self.assertEqual((self.check(), self.publish_delivery.call_count, self.mail.sent), (1, 1, []), "checking only queues")
        self.deliver_all()
        self.assertEqual(self.query("select channel_kind, sender, question, version from visitor_exchanges"),
                         [("gmail", ANN, "How long are returns accepted?", 1)])
        sent, = self.mail.sent
        reply = sent["message"]
        self.assertEqual((sent["user"], sent["from"], sent["to"]), (BOT, BOT, [ANN]))
        self.assertEqual((reply["From"], reply["To"], reply["Subject"], reply["In-Reply-To"], reply["References"],
                          reply["Auto-Submitted"]), (BOT, ANN, "Re: Returns", "<m1@example.com>", "<m1@example.com>", "auto-replied"))
        self.assertEqual(reply.get_content_type(), "text/plain")
        self.assertTrue(reply.get_content().strip())
        self.assertTrue(reply["Message-ID"] and reply["Date"])
        self.assertEqual(self.query("select status from channel_deliveries"), [("sent",)])
        self.assertEqual((self.row()["status"], self.row()["error"]), ("connected", None))
        self.assertEqual(self.count("visitor_exchanges"), 1)

    def test_visitors_history_shows_the_channel_and_usage_records_the_turn_as_gmail(self):
        self.mail.deliver()
        self.check()
        self.deliver_all()
        item = self.client.get(f"{self.base}/visitors").json()["items"][0]
        self.assertEqual((item["channel_kind"], item["channel_name"], item["sender"] if "sender" in item else ANN),
                         ("gmail", "Gmail", ANN))
        self.assertIn("gmail", {c for (c,) in self.query("select channel from usage_attempts where org_id = %s", self.org_id)})

    def test_the_subject_gets_one_re_and_a_reply_in_the_same_thread_continues_from_its_latest_exchange(self):
        self.mail.deliver(subject="Re: RE: Returns")
        self.mail.deliver(message_id="<m2@example.com>", subject="Re: Returns", in_reply_to="<m1@example.com>",
                          references="<m1@example.com>", body="And refunds?")
        self.mail.deliver(message_id="<other@example.com>", subject="Something else", body="Something else?")
        self.assertEqual(self.check(), 3)
        self.deliver_all()
        self.assertEqual([m["message"]["Subject"] for m in self.mail.sent], ["Re: Returns", "Re: Returns", "Re: Something else"])
        self.assertEqual(self.mail.sent[1]["message"]["References"], "<m1@example.com> <m2@example.com>")
        self.assertEqual(self.mail.sent[1]["message"]["In-Reply-To"], "<m2@example.com>")
        rows = {q: (id_, conv, prev) for id_, conv, prev, q in self.query(
            "select id, conversation_id, previous_exchange_id, question from visitor_exchanges")}
        first, follow, other = rows["How long are returns accepted?"], rows["And refunds?"], rows["Something else?"]
        self.assertEqual((follow[2], follow[1]), (first[0], first[1]))
        self.assertEqual((other[2], other[1] != first[1]), (None, True))
        self.assertIn("How long are returns accepted?", [m["content"] for m in self.model_calls()[1]["messages"]])
        keys = self.query("select thread_key from channel_deliveries order by created_at")
        self.assertEqual(keys, [("<m1@example.com>",), ("<m1@example.com>",), ("<other@example.com>",)])

    def test_the_reply_is_asked_for_a_source_list_only_while_sources_are_shown(self):
        system = lambda: self.provider.requests[-1][1]["messages"][0]["content"]
        self.mail.deliver()
        self.check()
        self.deliver_all()
        self.assertIn(SOURCE_LIST["gmail"], system())
        self.client.patch(f"{self.base}/assistant", json={"show_sources": False}).raise_for_status()
        self.mail.deliver(message_id="<m2@example.com>")
        self.check()
        self.deliver_all()
        self.assertEqual(len(self.mail.sent), 2)
        self.assertIn(CHANNEL_FORMATTING["gmail"], system())
        self.assertIn(NO_SOURCE_LIST, system())
        self.assertNotIn(SOURCE_LIST["gmail"], system())

    def test_a_missing_message_id_falls_back_to_the_uid_and_still_replies(self):
        self.mail.deliver(email(message_id=None))
        self.check()
        self.assertEqual(self.query("select external_id, thread_key from channel_deliveries"), [("<1000:1>", "<1000:1>")])
        self.deliver_all()
        reply = self.mail.sent[0]["message"]
        self.assertEqual((reply["In-Reply-To"], reply["References"]), (None, None))

    def test_a_whole_domain_on_the_list_answers_its_senders_and_only_them(self):
        self.mail.deliver(sender="carol@partner.example", message_id="<c@example.com>")
        self.mail.deliver(sender="carol@sub.partner.example", message_id="<d@example.com>", auth=GOOD.replace("example.com", "sub.partner.example"))
        self.mail.deliver(sender=BOB, message_id="<b@example.com>")
        self.assertEqual(self.check(), 1)
        self.assertEqual(self.query("select sender from channel_deliveries"), [("carol@partner.example",)])

    def test_quoted_history_and_the_signature_are_stripped(self):
        self.mail.deliver(body="Can I return a sale item?\n\nOn Tue, 2 Dec 2025 at 10:00, Support <help@example.com>\nwrote:\n"
                               "> Returns are accepted within 30 days.\n> Sale items too.\n\n-- \nAnn\nSent from my phone\n")
        self.mail.deliver(message_id="<m2@example.com>", body="> Earlier answer\n\nThanks, and refunds?\n")
        self.mail.deliver(message_id="<m3@example.com>", body="On Mon, Ann <ann@example.com> wrote:\n> Hello\n\nBottom-posted answer\n")
        self.check()
        self.assertEqual(sorted(q for (q,) in self.query("select question from channel_deliveries")),
                         ["Bottom-posted answer", "Can I return a sale item?", "Thanks, and refunds?"])

    def test_text_in_html_only_mail_is_read_without_its_quote_or_scripts(self):
        self.mail.deliver(body="<div>How long <b>are</b> returns accepted?<br>Thanks</div><script>alert(1)</script>"
                               "<blockquote>Older text</blockquote>", subtype="html")
        self.check()
        self.assertEqual(self.query("select question from channel_deliveries"), [("How long are returns accepted?\nThanks",)])

    def test_attachments_are_ignored(self):
        message = email(body="See the file.")
        from email import message_from_bytes, policy
        parsed = message_from_bytes(message, policy=policy.default)
        parsed.add_attachment(b"binary", maintype="application", subtype="pdf", filename="x.pdf")
        self.mail.deliver(parsed.as_bytes())
        self.check()
        self.assertEqual(self.query("select question from channel_deliveries"), [("See the file.",)])

    def test_a_reply_to_the_sender_goes_only_to_that_address(self):
        self.mail.deliver(sender='"Ann; Cc: x@evil.example" <ann@example.com>', reply_to="boss@evil.example")
        self.check()
        self.deliver_all()
        self.assertEqual(self.mail.sent[0]["to"], [ANN])


class AnswerAddressTests(GmailCase):
    HI, SALES = "hi@example.com", "sales@example.com"

    def setUp(self):
        super().setUp()
        self.live(users=[])

    def limit(self, *addresses, org_id=None):
        response = self.client.patch(self.channel_url("gmail", org_id), json={"config": {"answer_addresses": list(addresses)}})
        self.assertEqual(response.status_code, 200, response.text)

    def test_only_mail_written_to_a_chosen_address_is_answered_and_from_that_address(self):
        self.limit(self.HI, self.SALES)
        for number, to in enumerate((BOT, "Hi <HI@Example.com>", "admin@example.com", f"{BOB}, {self.SALES}", "nothi@example.com")):
            self.mail.deliver(email(to=to, message_id=f"<m{number}@example.com>"))
        self.assertEqual(self.check(), 2)
        self.deliver_all()
        self.assertEqual([(m["user"], m["from"], m["message"]["From"], m["to"]) for m in self.mail.sent],
                         [(BOT, BOT, self.HI, [ANN]), (BOT, BOT, self.SALES, [ANN])])
        self.assertEqual(self.count("visitor_exchanges"), 2, "ignored mail is not stored")
        self.assertEqual(self.state()["cursor"]["last_uid"], 5, "ignored mail is not read again")

    def test_a_copied_address_counts_and_a_delivery_header_does_not(self):
        self.limit(self.HI)
        self.mail.deliver(email(to=BOB, message_id="<cc@example.com>", cc=self.HI))
        self.mail.deliver(email(to=BOB, message_id="<bcc@example.com>", delivered_to=self.HI))
        self.assertEqual(self.check(), 1)
        self.assertEqual(self.query("select external_id from channel_deliveries"), [("<cc@example.com>",)])

    def test_mail_from_one_of_the_chosen_addresses_is_never_answered(self):
        self.limit(self.HI, self.SALES)
        self.mail.deliver(email(sender=self.SALES, to=self.HI))
        self.assertEqual(self.check(), 0)
        self.nothing_happened()

    def test_without_the_setting_all_mail_is_answered_from_the_connected_address(self):
        self.limit(self.HI)
        self.limit()
        self.mail.deliver(email(to=self.SALES))
        self.assertEqual(self.check(), 1)
        self.deliver_all()
        self.assertEqual(self.mail.sent[0]["message"]["From"], BOT)

    def test_replies_show_the_sender_name_beside_the_address_they_come_from(self):
        url = self.channel_url("gmail")
        saved = self.client.patch(url, json={"config": {"sender_name": "  Müller,   Support "}})
        self.assertEqual((saved.status_code, saved.json()["config"]),
                         (200, {"address": BOT, "allowed_users": [], "sender_name": "Müller, Support"}))
        self.mail.deliver(message_id="<own@example.com>")
        self.check()
        self.limit(self.HI)
        self.mail.deliver(email(to=self.HI, message_id="<hi@example.com>"))
        self.check()
        self.deliver_all()
        senders = [m["message"]["From"].addresses[0] for m in self.mail.sent]
        self.assertEqual([(s.display_name, s.addr_spec) for s in senders], [("Müller, Support", BOT), ("Müller, Support", self.HI)])
        self.assertEqual([(m["from"], m["to"]) for m in self.mail.sent], [(BOT, [ANN])] * 2)
        self.assertEqual(self.client.patch(url, json={"config": {"sender_name": ""}}).json()["config"]["answer_addresses"], [self.HI])
        self.mail.deliver(email(to=self.HI, message_id="<plain@example.com>"))
        self.check()
        self.deliver_all()
        self.assertEqual(self.mail.sent[-1]["message"]["From"], self.HI)

    def test_a_sender_name_cannot_add_headers_or_run_too_long(self):
        url = self.channel_url("gmail")
        for bad in ("x" * 81, "Support\x00", "Support\x1b[0m"):
            self.assertEqual(self.client.patch(url, json={"config": {"sender_name": bad}}).status_code, 422, repr(bad))
        joined = self.client.patch(url, json={"config": {"sender_name": "Support\r\nBcc: x@evil.example"}})
        self.assertEqual(joined.json()["config"]["sender_name"], "Support Bcc: x@evil.example")
        self.mail.deliver()
        self.check()
        self.deliver_all()
        sent, = self.mail.sent
        self.assertEqual((sent["message"]["Bcc"], sent["to"], sent["message"]["From"].addresses[0].addr_spec), (None, [ANN], BOT))

    def test_one_organizations_addresses_do_not_limit_another(self):
        other = self.create_org("Globex")
        self.mail.accounts[OTHER_BOT] = OTHER_PASSWORD
        self.live(other, address=OTHER_BOT, password=OTHER_PASSWORD, users=[])
        self.limit(self.HI)
        self.mail.deliver()
        self.mail.deliver(to=OTHER_BOT)
        self.assertEqual((self.check(), self.check(other)), (0, 1))
        self.deliver_all(other)
        self.assertEqual([(m["user"], m["message"]["From"]) for m in self.mail.sent], [(OTHER_BOT, OTHER_BOT)])


class IgnoredTests(GmailCase):
    def setUp(self):
        super().setUp()
        self.live(users=[ANN, "@example.com", "@mail.example.com", BOT, "mailer-daemon@example.com", "noreply@example.com"])

    def test_mail_the_assistant_must_not_answer_is_dropped_with_nothing_stored_and_no_model_call(self):
        failing = "mx.google.com; dkim=fail header.i=@example.com; dmarc=fail (p=NONE) header.from=example.com"
        forged = {"Authentication_Results": "mx.google.com; dkim=pass header.i=@example.com; dmarc=pass header.from=example.com"}
        ignored = {
            "not on the list": dict(sender=STRANGER, auth=GOOD.replace("example.com", "evil.example")),
            "no authentication": dict(auth=None),
            "failed authentication": dict(auth=failing),
            "forged lower header": dict(auth=failing, **forged),
            "another host's header": dict(auth="evil.example; dmarc=pass header.from=example.com"),
            "forged only below an empty one": dict(auth="mx.google.com; none", **forged),
            "dkim for another domain": dict(auth="mx.google.com; dkim=pass header.i=@evil.example"),
            "dkim for a lookalike": dict(auth="mx.google.com; dkim=pass header.i=@notexample.com"),
            "pass in a comment": dict(auth="mx.google.com; spf=pass (dmarc=pass dkim=pass)"),
            "auto reply": dict(Auto_Submitted="auto-replied"),
            "auto generated": dict(Auto_Submitted="auto-generated; reason=x"),
            "bulk": dict(Precedence="bulk"),
            "junk": dict(Precedence="Junk"),
            "list": dict(Precedence="list"),
            "list id": dict(List_Id="<news.example.com>"),
            "mailer daemon": dict(sender="mailer-daemon@example.com"),
            "no reply": dict(sender="noreply@example.com"),
            "bounce report": dict(report=True),
            "own mail": dict(sender=BOT),
            "own mail in capitals": dict(sender="Assistant@Gmail.com"),
            "empty": dict(body="  \n"),
            "only quoted text": dict(body="> Please\n> answer"),
            "only a signature": dict(body="-- \nAnn"),
            "too long": dict(body="x" * 1001),
            "no sender": dict(sender=""),
        }
        for number, (name, fields) in enumerate(ignored.items()):
            with self.subTest(name):
                self.mail.deliver(email(message_id=f"<ignored{number}@example.com>", **fields))
        self.assertEqual(self.check(), 0)
        self.nothing_happened()

    def test_a_message_that_declares_it_is_not_automated_is_answered(self):
        self.mail.deliver(Auto_Submitted="no")
        self.mail.deliver(message_id="<d@example.com>", auth="mx.google.com; dkim=pass header.i=@example.com")
        self.mail.deliver(message_id="<s@example.com>", auth="mx.google.com; dkim=pass header.d=example.com",
                          sender="ann@mail.example.com")
        self.assertEqual(self.check(), 3)

    def test_a_forged_header_above_gmails_own_is_not_what_decides(self):
        # The sender wrote a passing header, and Gmail added its own failing one on top of it.
        self.mail.deliver(auth="mx.google.com; dmarc=fail header.from=example.com",
                          Authentication_Results="mx.google.com; dmarc=pass header.from=example.com")
        self.assertEqual(self.check(), 0)

    def test_unreadable_bytes_are_skipped_and_the_cursor_moves_past_them(self):
        self.mail.deliver(b"\xff\xfe\x00 not an email at all")
        self.mail.deliver(email(message_id="<fine@example.com>"))
        self.assertEqual(self.check(), 1)
        self.assertEqual(self.state()["cursor"]["last_uid"], 2)

    def test_parse_returns_flagged_inbound_for_garbage(self):
        inbound = parse(b"\x00\x01", 7, 1000, BOT)
        self.assertTrue(inbound.bot)
        self.assertEqual(inbound.cursor, {"uidvalidity": 1000, "last_uid": 7})


class CompetingChecksTests(GmailCase):
    def test_refetching_the_same_message_inserts_nothing(self):
        self.live()
        self.mail.deliver()
        self.check()
        self.state()
        # The cursor is lost, as after an interrupted write, so the same mail is fetched again.
        with self.database() as db:
            db.execute("update channels set state = '{}'::json where kind = 'gmail' and org_id = %s", (self.org_id,))
        self.assertEqual(self.check(), 0, "no cursor means a fresh start at the end of the inbox")
        self.query("update channels set state = %s::json where kind = 'gmail' and org_id = %s",
                   json.dumps({"cursor": {"uidvalidity": 1000, "last_uid": 0}}), self.org_id)
        self.assertEqual(self.check(), 0)
        self.assertEqual((self.count("channel_deliveries"), self.publish_delivery.call_count), (1, 1))
        self.deliver_all()
        self.assertEqual((len(self.mail.sent), self.count("visitor_exchanges")), (1, 1))

    def test_two_checks_racing_for_the_same_mail_produce_one_delivery_and_one_reply(self):
        self.live()
        self.mail.deliver()
        barrier = Barrier(2)
        fetch = self.adapter.fetch

        def forced(credentials, cursor):
            result = fetch(credentials, cursor)
            barrier.wait(10)  # Both checks hold the message before either one inserts it.
            return result

        with patch.object(self.adapter, "fetch", forced), ThreadPoolExecutor(2) as pool:
            queued = sorted(pool.map(lambda _: self.check(), range(2)))
        self.assertEqual((queued, self.count("channel_deliveries"), self.publish_delivery.call_count), ([0, 1], 1, 1))
        self.deliver_all()
        self.deliver_all()
        self.assertEqual((len(self.mail.sent), self.count("visitor_exchanges"), len(self.model_calls())), (1, 1, 1))

    def test_a_check_waits_for_the_organizations_lock_and_a_busy_organization_is_skipped(self):
        self.live()
        self.mail.deliver()
        before = len(self.mail.commands)
        called, stopped = Event(), Event()

        class Busy:
            attempts = 0

            def acquire(self, blocking=True):
                Busy.attempts += 1
                called.set()
                return False

            def release(self):
                raise AssertionError("a lock that was never taken is not released")

        def stop_after_the_first_round(seconds):
            stopped.set()

        with patch.object(stopped, "wait", stop_after_the_first_round):
            poll_mailboxes(self.services, lambda org_id: Busy(), stopped, 0)
        self.assertEqual((called.is_set(), Busy.attempts), (True, 1))
        self.assertEqual((self.count("channel_deliveries"), len(self.mail.commands)), (0, before), "a busy organization is not checked")

    def test_one_failed_mailbox_does_not_starve_the_next_in_the_same_round(self):
        stopped, checked, lock = Event(), [], Lock()
        channels = self.services.channels
        mailboxes = [(self.org_id, "first"), (self.org_id, "second")]

        def check(org_id, channel_id):
            checked.append((org_id, channel_id))
            if channel_id == "first":
                raise RuntimeError("private-mailbox-sentinel")

        with patch.object(channels, "polled", return_value=mailboxes), \
                patch.object(channels, "check", check), patch.object(stopped, "wait", lambda _: stopped.set()), \
                self.assertLogs(level=logging.WARNING) as logs:
            poll_mailboxes(self.services, lambda _: lock, stopped)
        self.assertEqual(checked, mailboxes)
        self.assertFalse(lock.locked())
        self.assertNotIn("private-mailbox-sentinel", "\n".join(logs.output))

    def test_the_worker_thread_checks_each_organization_under_its_lock_and_survives_a_failure(self):
        self.live()
        self.mail.deliver()
        taken, stopped, rounds = [], Event(), []

        class Lock:
            def acquire(self, blocking=True):
                taken.append(blocking)
                return True

            def release(self):
                taken.append("released")

        real = self.services.channels.check

        def check(org_id, channel_id):
            rounds.append(org_id)
            if len(rounds) == 1:
                raise RuntimeError("private-mailbox-sentinel")
            result = real(org_id, channel_id)
            stopped.set()
            return result

        with patch.object(self.services.channels, "check", check), self.assertLogs(level=logging.WARNING) as logs:
            thread = Thread(target=poll_mailboxes, args=(self.services, lambda org_id: Lock(), stopped, 0.01))
            thread.start()
            self.assertTrue(stopped.wait(30))
            thread.join(10)
        self.assertEqual((rounds, taken[:3], self.count("channel_deliveries")), ([self.org_id] * 2, [False, "released", False], 1))
        self.assertNotIn("private-mailbox-sentinel", "\n".join(logs.output))


class FailureTests(GmailCase):
    def test_a_failed_send_fails_the_delivery_once_records_attention_and_recovery_never_resends(self):
        self.live()
        self.mail.deliver()
        self.check()
        self.mail.refuse_send = True
        with self.assertLogs(level=logging.WARNING) as logs:
            self.deliver_all()
        status, reason = self.query("select status, reason from channel_deliveries")[0]
        self.assertEqual((status, reason), ("failed", "Gmail refused to send the reply."))
        self.assertNotIn(APP_PASSWORD, "\n".join(logs.output) + reason)
        self.assertEqual((self.mail.attempts, self.mail.sent, self.count("visitor_exchanges")), (1, [], 1))
        row = self.row()
        self.assertEqual((row["status"], row["error"]), ("attention", reason))
        self.mail.refuse_send = False
        restart_worker(self.deliveries, self.org_id)
        self.deliver_all()
        self.assertEqual((self.mail.attempts, self.mail.sent), (1, []), "a failed reply is not sent again")
        self.assertEqual(self.check(), 0)
        self.assertEqual(self.mail.attempts, 1)
        self.assertEqual((self.row()["status"], self.row()["error"]), ("connected", None), "a good check clears it")

    def test_a_crash_while_sending_fails_the_row_on_recovery_and_never_resends(self):
        self.live()
        self.mail.deliver()
        self.check()
        (delivery_id,) = self.query("select id from channel_deliveries")[0]
        with patch.object(self.adapter, "send", side_effect=SystemExit("the process died")), pytest.raises(SystemExit):
            self.deliveries.execute(self.org_id, delivery_id)
        self.assertEqual(self.query("select status from channel_deliveries"), [("sending",)])
        restart_worker(self.deliveries, self.org_id)
        self.deliveries.execute(self.org_id, delivery_id)
        self.assertEqual((self.query("select status from channel_deliveries"), self.mail.sent), ([("failed",)], []))

    def test_an_unreachable_mailbox_is_recorded_without_moving_the_cursor_and_clears_when_it_returns(self):
        self.live()
        self.mail.deliver()
        cursor = self.state()["cursor"]
        with patch.object(self.adapter, "imap_port", 9):
            self.assertIsNone(self.check())
        row = self.row()
        self.assertEqual((row["status"], row["error"]), ("attention", "Gmail could not be reached. Try again."))
        self.assertEqual(self.state()["cursor"], cursor)
        self.mail.accounts[BOT] = "rotated-password-1"
        self.assertIsNone(self.check())
        self.assertEqual(self.row()["error"][:14], "Gmail rejected")
        self.mail.accounts[BOT] = APP_PASSWORD
        self.assertEqual(self.check(), 1, "the mail that waited is answered, once")
        self.assertEqual((self.row()["status"], self.row()["error"]), ("connected", None))
        self.assertNotIn(APP_PASSWORD, json.dumps(self.row()))

    def test_a_turned_off_channel_answers_nothing_it_already_queued(self):
        self.live()
        self.mail.deliver()
        self.check()
        self.client.patch(self.channel_url("gmail"), json={"enabled": False})
        self.deliver_all()
        self.assertEqual((self.query("select status from channel_deliveries"), self.mail.sent, self.model_calls()),
                         ([("failed",)], [], []))


class IsolationTests(GmailCase):
    def test_two_mailboxes_in_one_org_keep_separate_cursors_threads_and_credentials(self):
        self.mail.accounts[OTHER_BOT] = OTHER_PASSWORD
        self.live(users=[ANN])
        first = self.row()["id"]
        second = self.connect(name="Other", address=OTHER_BOT, password=OTHER_PASSWORD, users=[BOB])["id"]
        self.assertEqual(self.client.patch(f"{self.base}/channels/{second}", json={
            "enabled": True, "instructions": "Mention shipping."}).status_code, 200)
        for address, allowed, denied in ((BOT, ANN, BOB), (OTHER_BOT, BOB, ANN)):
            self.mail.deliver(sender=allowed, message_id="<same@example.com>", to=address)
            self.mail.deliver(sender=denied, message_id="<denied@example.com>", to=address)
        for channel in (first, second):
            self.assertEqual(self.check(channel_id=channel), 1)
            self.assertEqual(self.check(channel_id=channel), 0)
        self.deliver_all()
        self.assertEqual([(m["user"], m["to"]) for m in self.mail.sent], [(BOT, [ANN]), (OTHER_BOT, [BOB])])
        self.assertEqual([("Mention shipping." in request["messages"][0]["content"])
                          for request in self.model_calls()], [False, True])
        self.assertEqual(set(self.query("select channel_id from visitor_exchanges where org_id = %s", self.org_id)),
                         {(first,), (second,)})


    def test_each_organization_checks_and_answers_with_its_own_mailbox_senders_and_credentials(self):
        other = self.create_org("Globex")
        self.mail.accounts[OTHER_BOT] = OTHER_PASSWORD
        self.live(users=[ANN])
        self.live(other, address=OTHER_BOT, password=OTHER_PASSWORD, users=[BOB])
        self.mail.deliver(sender=ANN, message_id="<acme@example.com>")
        self.mail.deliver(sender=BOB, message_id="<globex@example.com>", to=OTHER_BOT)
        self.mail.deliver(sender=BOB, message_id="<wrong-person-acme@example.com>")
        self.mail.deliver(sender=ANN, message_id="<wrong-person-globex@example.com>", to=OTHER_BOT)
        self.assertEqual((self.check(), self.check(other)), (1, 1))
        self.assertEqual(self.query("select external_id from channel_deliveries where org_id = %s", self.org_id),
                         [("<acme@example.com>",)])
        self.assertEqual(self.query("select external_id from channel_deliveries where org_id = %s", other),
                         [("<globex@example.com>",)])
        self.deliver_all()
        self.deliver_all(other)
        self.assertEqual([(m["user"], m["to"]) for m in self.mail.sent], [(BOT, [ANN]), (OTHER_BOT, [BOB])])
        self.assertEqual({user for kind, user, _ in self.mail.logins if kind == "imap"}, {BOT, OTHER_BOT})
        stored = {org: self.query("select secret from channels where org_id = %s and kind = 'gmail'", org)[0][0]
                  for org in (self.org_id, other)}
        self.assertNotEqual(*stored.values())
        for sentinel in (APP_PASSWORD, OTHER_PASSWORD):
            self.assertNotIn(sentinel, "".join(stored.values()))
        self.assertEqual(self.services.channels.credentials(other, self.channel_id("gmail", other))["app_password"], OTHER_PASSWORD)
        self.assertEqual(self.services.channels.credentials(self.org_id, self.channel_id("gmail"))["app_password"], APP_PASSWORD)
        self.assertEqual({cursor for cursor in (self.state()["cursor"]["last_uid"], self.state(other)["cursor"]["last_uid"])}, {2})
        self.assertEqual(self.count("visitor_exchanges"), 1)
        self.assertEqual(self.count("visitor_exchanges", other), 1)

    def test_one_organizations_disconnect_and_settings_leave_the_other_untouched(self):
        other = self.create_org("Globex")
        self.mail.accounts[OTHER_BOT] = OTHER_PASSWORD
        self.live(users=[ANN])
        self.live(other, address=OTHER_BOT, password=OTHER_PASSWORD, users=[BOB])
        self.assertEqual(self.client.delete(self.channel_url("gmail", other)).status_code, 204)
        self.assertEqual(self.row()["config"], {"address": BOT, "allowed_users": [ANN]})
        self.assertEqual(self.services.channels.polled("gmail"), [(self.org_id, self.channel_id("gmail"))])
        self.assertNotIn("gmail", [i["kind"] for i in self.client.get(f"{self.base_of(other)}/channels").json()])
        self.assertEqual(self.client.post(f"{self.channel_url('gmail', other)}/test").status_code, 404)

    def test_a_signed_out_client_cannot_reach_another_organizations_gmail(self):
        other = self.create_org("Globex")
        self.mail.accounts[OTHER_BOT] = OTHER_PASSWORD
        self.live(users=[ANN])
        self.connect(other, address=OTHER_BOT, password=OTHER_PASSWORD, users=[BOB])
        self.client.cookies.clear()
        for org in (self.org_id, other):
            self.assertEqual(self.client.post(f"{self.channel_url('gmail', org)}/test").status_code, 401)


class RetentionTests(GmailCase):
    def test_purge_removes_gmail_deliveries_with_their_reply_data(self):
        self.live()
        self.mail.deliver(message_id="<old@example.com>", subject="Old private subject")
        self.mail.deliver(message_id="<new@example.com>", subject="New subject")
        self.check()
        self.deliver_all()
        old, = self.query("select id from channel_deliveries where external_id = '<old@example.com>'")[0]
        self.assertEqual(self.query("select reply->>'subject' from channel_deliveries where id = %s", old), [("Re: Old private subject",)])
        long_ago = (datetime.now(timezone.utc) - timedelta(days=40)).isoformat()
        self.query("update channel_deliveries set created_at = %s where id = %s", long_ago, old)
        self.query("update visitor_exchanges set created_at = %s where question = %s", long_ago, "How long are returns accepted?")
        self.services.visitors.history.purge(self.org_id, 30)
        remaining = self.query("select external_id, reply->>'subject' from channel_deliveries")
        self.assertEqual(remaining, [("<new@example.com>", "Re: New subject")])
        self.assertNotIn("Old private subject", str(self.query("select reply from channel_deliveries")))


class TestParsing:
    def test_questions_are_cleaned(self):
        assert question_of("Hi\n> quoted\n-- \nsig") == "Hi"
        assert question_of("On Mon, 1 Dec 2025 at 10:00 Ann <a@b.c> wrote:\n> x\n\nAnswer") == "Answer"
        assert question_of("A\r\nB\r\n\r\n\r\n\r\nC") == "A\nB\n\nC"

    def test_the_adapter_defaults_to_gmails_hosts(self):
        adapter = GmailAdapter()
        assert (adapter.imap_host, adapter.imap_port, adapter.smtp_host, adapter.smtp_port) == (
            "imap.gmail.com", 993, "smtp.gmail.com", 465)
        assert adapter.timeout > 0 and adapter.context.check_hostname


def test_the_channels_migration_has_gmail_and_the_reply_column_and_round_trips():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "head")
        with engine.begin() as db:
            columns = {c["name"]: c for c in inspect(db).get_columns("channel_deliveries")}
            assert columns["reply"]["nullable"] and "channel_kind" not in columns
            constraints = {c["name"]: c["sqltext"] for kind in ("channels", "visitor_exchanges")
                           for c in inspect(db).get_check_constraints(kind)}
            assert "gmail" in constraints["ck_channel_kind"] and "gmail" in constraints["ck_visitor_exchange_channel"]
            db.exec_driver_sql("insert into organizations (id, name, created_at, updated_at) values ('a','A','now','now')")
            db.exec_driver_sql("insert into channels (id, org_id, kind, name, enabled, config, state, updated_at) values "
                               "('c1','a','gmail','Gmail',true,'{}','{}','t'), ('c2','a','slack','Slack',true,'{}','{}','t'), "
                               "('c3','a','gmail','Gmail two',true,'{}','{}','t')")
            db.exec_driver_sql("insert into visitor_exchanges (id, conversation_id, version, question, answer, status, sources,"
                               " channel_kind, channel_id, created_at, org_id) values "
                               "('x1','c',1,'q','a','answered','[]','gmail','c1','t','a'),"
                               " ('x2','c',1,'q','a','answered','[]','slack','c2','t','a')")
            db.exec_driver_sql("insert into channel_deliveries (id, channel_id, external_id, thread_key, sender, reply, status,"
                               " created_at, updated_at, org_id) values ('d1','c1','e','t','s','{\"to\": \"s\"}','queued','t','t','a'),"
                               " ('d2','c3','e','t','s','{\"to\": \"s\"}','queued','t','t','a')")
            db.exec_driver_sql("delete from channels where id = 'c1'")
            assert db.exec_driver_sql("select id from channel_deliveries").scalars().all() == ["d2"], "removal cascades"
            assert db.exec_driver_sql("select id, channel_kind, channel_id from visitor_exchanges order by id").all() == [
                ("x1", "gmail", None), ("x2", "slack", "c2")]
        migrate_to(engine, "pg_0005", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("select to_regclass('channel_deliveries')").scalar() is None
            assert db.exec_driver_sql("select count(*) from visitor_exchanges").scalar() == 2
        migrate_to(engine, "head")
        with engine.connect() as db:
            assert db.exec_driver_sql("select channel_kind from visitor_exchanges").scalars().all() == ["web", "web"]
