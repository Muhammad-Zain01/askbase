"""WhatsApp through Twilio: the same channel, worker and settings as through Meta, against a local stand-in for Twilio."""
import json
import logging
from unittest.mock import patch

import pytest

from app.channels.whatsapp_meta import LINKED_ELSEWHERE, NOT_DELIVERED, UNREACHABLE
from app.channels.whatsapp_twilio import NOT_LISTED, REFUSALS, REJECTED, SANDBOX, WhatsAppTwilioAdapter, sign, text_of
from app.core.errors import ServiceError
from channel_fixture import restart_worker
from support import final
from test_whatsapp import MINE, PUBLIC, WhatsAppCase
from twilio_fixture import (
    ANN, AUTH, BOB, NUMBER, OTHER_AUTH, OTHER_NUMBER, OTHER_SID, PROVIDER_TEXT, QUESTION, SID, FakeTwilio, message, signed, status,
)
from whatsapp_fixture import NUMBER as META_NUMBER

THEIRS = {"account_sid": OTHER_SID, "auth_token": OTHER_AUTH, "number": OTHER_NUMBER}


class TwilioCase(WhatsAppCase):
    def setUp(self):
        super().setUp()
        self.twilio = self.enterContext(FakeTwilio())
        adapter = self.services.channels.adapters["whatsapp"].twilio
        self.enterContext(patch.object(adapter, "api_url", f"{self.twilio.url}/2010-04-01"))
        self.enterContext(patch.object(adapter, "messaging_url", f"{self.twilio.url}/v2"))

    def create(self, org_id=None, **changes):
        return self.client.post(f"{self.base_of(org_id or self.org_id)}/channels/whatsapp", json={
            "provider": "twilio", "name": "WhatsApp", "contact": "help@example.com", "account_sid": SID, "auth_token": AUTH,
            "number": NUMBER, **changes})

    def push(self, form, channel_id=None, auth=AUTH, url=None):
        channel_id = channel_id or self.channel_id("whatsapp")
        path = f"/api/v1/channels/{channel_id}/webhook"
        body, headers = signed(form, url or PUBLIC + path, auth)
        return self.client.post(path, content=body, headers=headers)

    def arrive(self, *forms):
        for form in forms:
            response = self.push(form)
            self.assertEqual((response.status_code, response.text, response.headers["content-type"].split(";")[0]),
                             (200, "<Response/>", "text/xml"))

    def webhook_of(self, sid=SID):
        return self.twilio.senders[sid][0]["webhook"]


class TwilioSetupTests(TwilioCase):
    def test_connecting_checks_the_account_links_the_number_and_keeps_its_other_settings(self):
        body = self.connect()
        url = f"{PUBLIC}/api/v1/channels/{body['id']}/webhook"
        config = body["config"]
        self.assertEqual({key: config[key] for key in ("provider", "number", "name", "account_id", "phone_number_id", "verify_token")}, {
            "provider": "twilio", "number": NUMBER, "name": "Acme", "account_id": SID, "phone_number_id": "", "verify_token": ""})
        self.assertEqual((body["webhook_url"], body["webhook_state"], body["registered"], body["error"]), (url, "waiting", True, None))
        self.assertEqual(self.webhook_of(), {"callback_url": url, "callback_method": "POST", "fallback_url": "https://fallback.example.com"})
        secret, = self.query("select secret from channels where kind = 'whatsapp'")[0]
        self.assertNotIn(AUTH, secret + json.dumps(body) + self.client.get(f"{self.base}/channels").text)
        found = self.client.post(f"{self.channel_url('whatsapp')}/test").json()
        self.assertEqual(found, {"number": NUMBER, "name": "Acme", "registered": True, "connected": True})

    def test_saving_settings_keeps_the_connection(self):
        before = self.connect()["config"]
        url = self.channel_url("whatsapp")
        self.assertEqual(self.client.patch(url, json={"config": {"contact": "+1 650 555 0000", "account_id": OTHER_SID}}).status_code, 200)
        self.assertEqual(self.row()["config"], {**before, "contact": "+16505550000"})
        self.assertEqual(self.client.patch(url, json={"config": {"contact": NUMBER}}).status_code, 422)

    def test_malformed_input_is_refused_before_twilio_is_asked(self):
        for change in ({"account_sid": "AC123"}, {"account_sid": SID + "/../x"}, {"auth_token": "short"}, {"number": "4155238886"},
                       {"contact": NUMBER}, {"contact": ""}, {"provider": "meta"}, {"access_token": "x" * 30}, {"account_sid": "SK" + "a" * 32}):
            with self.subTest(change):
                self.assertEqual(self.create(**change).status_code, 422)
        self.assertEqual((self.twilio.sent(), self.count("channels")), ([], 2))

    def test_wrong_keys_create_nothing_and_say_what_to_copy(self):
        response = self.create(auth_token=OTHER_AUTH)
        self.assertEqual((response.status_code, response.json()["detail"]), (502, REJECTED))
        self.assertNotIn(PROVIDER_TEXT, response.text)
        self.assertEqual(self.count("channels"), 2)

    def test_a_number_that_sends_to_another_service_is_only_taken_over_when_asked(self):
        self.webhook_of()["callback_url"] = "https://other.example.com/hook"
        body = self.connect()
        self.assertEqual((body["status"], body["error"]), ("off", LINKED_ELSEWHERE))
        self.assertEqual(self.webhook_of()["callback_url"], "https://other.example.com/hook")
        self.assertEqual(self.client.put(f"{self.channel_url('whatsapp')}/webhook").status_code, 200)
        self.assertEqual(self.webhook_of()["callback_url"], body["webhook_url"])

    def test_the_sandbox_is_connected_by_hand_and_the_first_message_proves_it(self):
        self.twilio.senders[SID] = []
        channel_id = self.live()
        self.assertEqual((self.row()["error"], self.row()["webhook_state"]), (NOT_LISTED, "waiting"))
        test = f"{self.channel_url('whatsapp')}/test"
        self.assertFalse(self.client.post(test).json()["connected"])
        self.assertEqual(self.row()["error"], NOT_LISTED)
        self.assertEqual(self.client.put(f"{self.channel_url('whatsapp')}/webhook").status_code, 409)
        self.assertEqual(self.push(message(), channel_id).status_code, 200)
        self.assertTrue(self.client.post(test).json()["connected"])
        self.assertEqual((self.row()["error"], self.row()["webhook_state"]), (None, "receiving"))

    def test_a_new_auth_token_replaces_the_old_one_and_keys_of_the_other_provider_are_refused(self):
        self.live()
        url = f"{self.channel_url('whatsapp')}/credentials"
        self.assertEqual(self.client.put(url, json={"access_token": "E" * 30, "app_secret": "a" * 32}).status_code, 422)
        self.assertEqual(self.client.put(url, json={"auth_token": OTHER_AUTH}).status_code, 502)
        fresh = "c" * 32
        self.twilio.accounts[SID] = fresh
        self.assertEqual(self.client.put(url, json={"auth_token": fresh}).status_code, 200)
        self.assertEqual(self.push(message(), auth=AUTH).status_code, 401)
        self.assertEqual(self.push(message(), auth=fresh).status_code, 200)
        self.assertEqual(self.count("channel_deliveries"), 1)

    def test_a_meta_channel_refuses_twilio_keys_and_a_twilio_number_takes_no_pin_or_handshake(self):
        row = self.connect()
        self.assertEqual(self.client.post(f"{self.channel_url('whatsapp')}/registration", json={"pin": "123456"}).status_code, 404)
        self.assertEqual(self.shake(row["webhook_url"], "").status_code, 403)
        self.client.delete(self.channel_url("whatsapp"))
        self.assertEqual(WhatsAppCase.create(self).status_code, 201)
        self.assertEqual(self.client.put(f"{self.channel_url('whatsapp')}/credentials", json={"auth_token": AUTH}).status_code, 422)

    def test_a_number_connected_through_meta_cannot_be_connected_again_through_twilio(self):
        self.assertEqual(self.client.post(f"{self.base}/channels/whatsapp", json={
            "provider": "meta", "name": "Meta", "contact": "help@example.com", **MINE}).status_code, 201)
        self.twilio.senders[SID][0]["sender_id"] = f"whatsapp:+{META_NUMBER}"
        response = self.create(number=f"+{META_NUMBER}")
        self.assertEqual((response.status_code, response.json()["detail"]), (409, "This WhatsApp number is already connected to another channel."))
        self.assertIsNone(self.webhook_of()["callback_url"])

    def test_removing_lets_go_of_the_number_but_never_of_one_that_moved_on(self):
        self.connect()
        self.assertEqual(self.client.delete(self.channel_url("whatsapp")).status_code, 204)
        self.assertEqual((self.webhook_of()["callback_url"], self.webhook_of()["fallback_url"]), ("", "https://fallback.example.com"))
        self.connect()
        self.webhook_of()["callback_url"] = "https://other.example.com/hook"
        self.assertEqual(self.client.delete(self.channel_url("whatsapp")).status_code, 204)
        self.assertEqual(self.webhook_of()["callback_url"], "https://other.example.com/hook")


class TwilioMessageTests(TwilioCase):
    def test_a_message_is_answered_once_and_twilio_is_told_where_to_report(self):
        channel_id = self.live()
        self.arrive(message(), message())
        self.deliver_all()
        sent, = self.twilio.sent()
        self.assertEqual(sent, {"From": f"whatsapp:{NUMBER}", "To": f"whatsapp:{ANN}", "Body": sent["Body"],
                                "StatusCallback": f"{PUBLIC}/api/v1/channels/{channel_id}/webhook"})
        self.assertEqual((self.statuses(), self.row()["webhook_state"]), ([("sent", None)], "receiving"))
        self.assertEqual(self.query("select message_ids from channel_deliveries"), [(["SMout1"],)])

    def test_a_bad_signature_another_address_or_another_token_writes_nothing(self):
        channel_id = self.live()
        elsewhere = f"https://evil.example.com/api/v1/channels/{channel_id}/webhook"
        self.assertEqual([self.push(message(), auth=OTHER_AUTH).status_code, self.push(message(), url=elsewhere).status_code], [401, 401])
        body, headers = signed(message(), f"{PUBLIC}/api/v1/channels/{channel_id}/webhook")
        path = f"/api/v1/channels/{channel_id}/webhook"
        self.assertEqual(self.client.post(path, content=body + b"&Body=other", headers=headers).status_code, 401)
        self.assertEqual(self.client.post(path, content=body).status_code, 401)
        self.assertEqual((self.count("channel_deliveries"), self.row()["webhook_state"]), (0, "refused"))

    def test_other_numbers_accounts_and_files_without_words_are_ignored(self):
        self.live()
        self.arrive(message(number=OTHER_NUMBER), message(account=OTHER_SID, id="2"), message("", id="3", NumMedia="1", MediaContentType0="image/png"),
                    message("  ", id="4"), message(id="5", sender=NUMBER), status("SMunknown", "delivered"))
        self.assertEqual((self.count("channel_deliveries"), self.model_calls()), (0, []))

    def test_only_allowed_people_are_answered(self):
        self.live(allowed_users=[ANN])
        self.arrive(message(), message(id="2", sender=BOB))
        self.assertEqual(self.query("select sender from channel_deliveries"), [(ANN.removeprefix("+"),)])

    def test_a_long_answer_is_sent_in_parts_twilio_accepts(self):
        self.live()
        self.provider.scripts["Long?"] = [final(("🙂 word " * 500).strip(), [], "conversation")]
        self.arrive(message("Long?"))
        self.deliver_all()
        self.assertGreater(len(self.twilio.sent()), 2)
        self.assertEqual(len(self.query("select message_ids from channel_deliveries")[0][0]), len(self.twilio.sent()))

    def test_a_refused_person_fails_one_reply_and_an_account_problem_marks_the_channel(self):
        self.live()
        self.twilio.refuse = (400, 63015)
        self.arrive(message())
        self.deliver_all()
        self.assertEqual((self.statuses(), self.row()["error"]), ([("failed", SANDBOX)], None))
        self.twilio.refuse = (400, 63007)
        self.arrive(message(id="2"))
        self.deliver_all()
        self.assertEqual((self.statuses()[1], self.row()["error"]), (("failed", REFUSALS[63007]), REFUSALS[63007]))
        self.assertEqual(len(self.twilio.sent()), 2, "nothing is sent twice")

    def test_a_reply_that_twilio_could_not_deliver_is_marked_and_not_sent_again(self):
        self.live()
        self.arrive(message())
        self.deliver_all()
        self.arrive(status("SMout1", "sent"), status("SMout1", "undelivered", code=63024))
        self.assertEqual((self.statuses(), self.row()["error"]), ([("failed", NOT_DELIVERED)], None))
        self.arrive(status("SMout1", "failed", code=63051))
        self.assertEqual(self.row()["error"], REFUSALS[63051])
        self.arrive(status("SMout1", "delivered"))
        self.assertIsNone(self.row()["error"])
        restart_worker(self.deliveries, self.org_id)
        self.deliver_all()
        self.assertEqual(len(self.twilio.sent()), 1)

    def test_each_organization_answers_with_its_own_account(self):
        self.live()
        other = self.create_org("Globex")
        theirs = self.live(other, **THEIRS)
        self.assertEqual(self.push(message(number=OTHER_NUMBER, account=OTHER_SID), theirs).status_code, 401)
        self.assertEqual(self.push(message(number=OTHER_NUMBER, account=OTHER_SID), theirs, OTHER_AUTH).status_code, 200)
        self.assertEqual((self.count("channel_deliveries"), self.count("channel_deliveries", other)), (0, 1))
        self.deliver_all(other)
        self.assertEqual([item["From"] for item in self.twilio.sent()], [f"whatsapp:{OTHER_NUMBER}"])
        self.assertEqual(self.push(status("SMout1", "failed", code=63051)).status_code, 200)
        self.assertEqual(self.query("select status, reason from channel_deliveries"), [("sent", None)])

    def test_the_auth_token_is_in_no_log(self):
        with self.assertLogs(level=logging.DEBUG) as logs:
            logging.getLogger("test").debug("start")
            self.live()
            self.twilio.refuse = (400, 63007)
            self.arrive(message())
            self.deliver_all()
        for hidden in (AUTH, PROVIDER_TEXT, QUESTION):
            self.assertNotIn(hidden, "\n".join(logs.output))


def test_the_signature_matches_the_example_twilio_publishes():
    form = [("Digits", "1234"), ("To", "+18005551212"), ("From", "+14158675309"), ("Caller", "+14158675309"), ("CallSid", "CA1234567890ABCDE")]
    assert sign("12345", "https://mycompany.com/myapp.php?foo=1&bar=2", form) == "RSOYDt4T1cUTdK1PDd93/VVr8B8="


@pytest.mark.parametrize("form,text", [
    ({"Body": " Hi "}, "Hi"),
    ({"Body": "", "NumMedia": "1", "MediaContentType0": "audio/ogg"}, "[voice message]"),
    ({"Body": "This one?", "NumMedia": "1", "MediaContentType0": "image/jpeg"}, "[image] This one?"),
    ({"Body": "", "NumMedia": "1", "MediaContentType0": "image/webp"}, ""),
])
def test_a_file_reaches_the_model_as_the_same_mark_as_through_meta(form, text):
    assert text_of(form) == text


def test_a_failure_on_twilios_side_counts_as_out_of_reach():
    with FakeTwilio() as twilio, patch.object(twilio, "answer", return_value=(503, {"code": 1})):
        adapter = WhatsAppTwilioAdapter(f"{twilio.url}/2010-04-01", f"{twilio.url}/v2")
        with pytest.raises(ServiceError) as caught:
            adapter.test({"account_id": SID, "auth_token": AUTH, "number": NUMBER})
        assert caught.value.detail == UNREACHABLE
