"""Channels: each door to the assistant has its own switch, and a closed door answers nothing."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
from unittest.mock import patch

from sqlalchemy import event

from app.core.errors import TURN_SECONDS, ServiceError
from app.repositories.channel_repository import INTERRUPTED, UNKNOWN_OUTCOME, DeliveryRepository
from app.repositories.vector_repository import Target
from app.services.rag_service import RagService
from app.tools.prompts import CHANNEL_FORMATTING
from app.tools.registry import ToolRegistry
from app.tools.runtime import Turn
from channel_fixture import FakeAdapter, add_channel, inbound
from postgres import migrate_to
from support import chat_result
from test_assistant import UNAVAILABLE, AssistantCase


class ChannelSettingsTests(AssistantCase):
    def channels(self, org_id=None):
        response = self.client.get(f"{self.base_of(org_id or self.org_id)}/channels")
        self.assertEqual(response.status_code, 200, response.text)
        return {item["kind"]: item for item in response.json()}

    def test_a_channel_cannot_be_turned_on_before_a_release_exists(self):
        response = self.client.patch(self.channel_url("web"), json={"enabled": True})
        self.assertEqual((response.status_code, response.json()["detail"]),
                         (409, "Publish a release before turning a channel on."))
        self.assertFalse(self.channels()["web"]["enabled"])
        self.upload()
        self.client.post(f"{self.base}/releases")
        body = self.client.patch(self.channel_url("web"), json={"enabled": True}).json()
        self.assertEqual((body["enabled"], body["status"]), (True, "connected"))
        self.assertEqual(self.client.patch(self.channel_url("web"), json={"enabled": False}).json()["status"], "off")

    def test_origins_are_normalized_deduplicated_and_kept_when_the_channel_toggles(self):
        response = self.client.patch(self.channel_url("web"), json={"config": {"allowed_origins": [
            "https://Example.com/", "https://example.com", "http://localhost:3000", " https://shop.example.com:8443 "]}})
        self.assertEqual(response.status_code, 200, response.text)
        origins = ["https://example.com", "http://localhost:3000", "https://shop.example.com:8443"]
        self.assertEqual(response.json()["config"], {"allowed_origins": origins})
        self.go_live()
        self.share(False)
        self.assertEqual(self.channels()["web"]["config"], {"allowed_origins": origins})

    def test_bad_settings_are_refused_and_change_nothing(self):
        too_many = [f"https://site{n}.example.com" for n in range(21)]
        for kind, change in [
            ("web", {"config": {"allowed_origins": ["*"]}}), ("web", {"config": {"allowed_origins": ["example.com"]}}),
            ("web", {"config": {"allowed_origins": ["ftp://example.com"]}}),
            ("web", {"config": {"allowed_origins": ["https://example.com/chat"]}}),
            ("web", {"config": {"allowed_origins": ["https://user@example.com"]}}),
            ("web", {"config": {"allowed_origins": ["https://example.com:99999"]}}),
            ("web", {"config": {"allowed_origins": too_many}}), ("web", {"config": {"other": 1}}),
            ("api", {"config": {"allowed_origins": []}}), ("web", {"enabled": None}), ("web", {"config": None}),
            ("web", {"unknown": 1}), ("slack", {"config": {"allowed_users": ["u1"]}}), ("nothing", {"enabled": False}),
        ]:
            with self.subTest(kind=kind, change=change):
                self.assertEqual(self.client.patch(self.channel_url(kind), json=change).status_code, 422)
        self.assertEqual(self.channels()["web"]["config"], {"allowed_origins": []})

    def test_keys_belong_to_the_api_row_only(self):
        created = self.create_key("Server")
        channels = self.channels()
        self.assertEqual([key["id"] for key in channels["api"]["keys"]], [created["id"]])
        self.assertIsNone(channels["web"]["keys"])
        self.assertNotIn("key", channels["api"]["keys"][0])

    def test_one_organizations_channels_never_cross_into_another(self):
        other = self.create_org("Globex")
        self.go_live()
        self.go_live(other)
        self.share(True)
        mine = self.create_key("Acme key")
        theirs = self.create_key("Globex key", org_id=other)
        self.client.patch(self.channel_url("web", other), json={"config": {"allowed_origins": ["https://globex.example"]}})
        self.share(False, other)
        self.assertEqual(self.channels()["web"]["config"], {"allowed_origins": []})
        self.assertTrue(self.channels()["web"]["enabled"])
        self.assertFalse(self.channels(other)["web"]["enabled"])
        self.assertEqual([key["id"] for key in self.channels()["api"]["keys"]], [mine["id"]])
        self.assertEqual([key["id"] for key in self.channels(other)["api"]["keys"]], [theirs["id"]])
        self.assertEqual(self.client.delete(f"{self.channel_url('api')}/keys/{theirs['id']}").status_code, 404)
        self.assertEqual(self.respond(theirs["key"]).status_code, 404, "its own channel is off")
        self.assertEqual(self.respond(mine["key"]).status_code, 200)

    def test_each_door_follows_its_own_switch(self):
        self.go_live()
        key = self.create_key()["key"]
        chat = lambda: self.client.post(f"{self.public()}/chat", json={"question": "How long?"})
        hosted = lambda: [self.client.get(self.public()), chat(),
                          self.client.post(f"{self.public()}/openai/v1/responses", json={"model": "askbase", "input": "x"})]
        self.client.patch(self.channel_url("web"), json={"enabled": False})
        for response in hosted():
            self.assertEqual(response.status_code, 404)
            self.assertIn(UNAVAILABLE, response.text)
        self.assertEqual(self.respond(key).status_code, 200)
        self.client.patch(self.channel_url("web"), json={"enabled": True})
        self.client.patch(self.channel_url("api"), json={"enabled": False})
        self.assertEqual(self.client.get(self.public()).status_code, 200)
        self.assertEqual(chat_result(chat())["status"], "answered")
        response = self.respond(key)
        self.assertEqual((response.status_code, response.json()["detail"]), (404, UNAVAILABLE))
        self.assertEqual(self.client.post("/v1/responses", json={"model": "askbase", "input": "x"},
                                          headers={"Authorization": f"Bearer {key}"}).status_code, 404)
        self.assertEqual(self.client.get("/v1/models", headers={"Authorization": f"Bearer {key}"}).status_code, 404)

    def test_without_a_release_every_channel_answers_not_available(self):
        self.go_live()
        key = self.create_key()["key"]
        with self.database() as db:
            db.execute("delete from releases where org_id = %s", (self.org_id,))
        for response in (self.client.get(self.public()), self.client.post(f"{self.public()}/chat", json={"question": "x"}),
                         self.respond(key)):
            self.assertEqual((response.status_code, response.json()["detail"]), (404, UNAVAILABLE))


class ChannelMigrationTests(AssistantCase):
    def rows(self):
        with self.database() as db:
            return db.execute("select org_id, kind, enabled, config from channels order by org_id, kind").fetchall()

    def test_downgrade_and_upgrade_keep_sharing_and_websites_and_everything_still_answers(self):
        other = self.create_org("Globex")
        self.go_live()
        key = self.create_key()["key"]
        origins = ["https://example.com", "http://localhost:3000"]
        self.client.patch(self.channel_url("web"), json={"config": {"allowed_origins": origins}})
        before = self.rows()
        migrate_to(self.engine, "pg_0005", downgrade=True)
        with self.database() as db:
            assert db.execute("select to_regclass('channels')").fetchone() == (None,)
            old = db.execute("select org_id, published, allowed_origins from assistants order by org_id").fetchall()
        self.assertEqual(sorted(old), sorted([(self.org_id, True, origins), (other, False, [])]))
        migrate_to(self.engine, "head")
        after = self.rows()
        self.assertEqual([row[1:] for row in after if row[0] == self.org_id],
                         [("api", True, {}), ("web", True, {"allowed_origins": origins})])
        self.assertEqual([row[1:] for row in after if row[0] == other],
                         [("api", False, {}), ("web", False, {"allowed_origins": []})])
        self.assertEqual(after, before)
        self.assertEqual(self.client.get(self.public()).status_code, 200)
        self.assertEqual(chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))["status"], "answered")
        self.assertEqual(self.respond(key).status_code, 200)
        self.assertEqual(self.client.get(self.public(other)).status_code, 404)


def test_populated_database_upgrades_to_channels_and_downgrades_back():
    from postgres import test_schema as isolated_schema

    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0005")
        with engine.begin() as db:
            db.exec_driver_sql("""
                INSERT INTO organizations (id,name,created_at,updated_at,last_release_number)
                  VALUES ('a','Alpha','t','t',1), ('b','Beta','t','t',0);
                INSERT INTO assistants (org_id,instructions,chat_model,top_k,published,show_sources,allowed_origins,
                  history_retention_days,updated_at) VALUES
                  ('a','Hi',NULL,5,true,true,'["https://example.com","http://localhost:3000"]',30,'u1'),
                  ('b','',NULL,5,false,true,'[]',90,'u2');
                INSERT INTO api_keys (id,name,prefix,digest,created_at,org_id) VALUES ('k','Key','ab_1','d','t','a')
            """)
        migrate_to(engine, "head")
        with engine.connect() as db:
            rows = db.exec_driver_sql("SELECT org_id,kind,enabled,config,secret,state FROM channels ORDER BY 1,2").all()
            assert rows == [
                ("a", "api", True, {}, None, {}),
                ("a", "web", True, {"allowed_origins": ["https://example.com", "http://localhost:3000"]}, None, {}),
                ("b", "api", False, {}, None, {}),
                ("b", "web", False, {"allowed_origins": []}, None, {})]
            assert len({r[0] for r in db.exec_driver_sql("SELECT id FROM channels").all()}) == 4
            columns = {r[0] for r in db.exec_driver_sql(
                "SELECT column_name FROM information_schema.columns WHERE table_name='assistants' AND table_schema=current_schema()")}
            assert {"published", "allowed_origins"}.isdisjoint(columns) and "instructions" in columns
            assert db.exec_driver_sql("SELECT count(*) FROM api_keys").scalar() == 1
        with engine.begin() as db:  # Only the API channel is on: the old single switch was on.
            db.exec_driver_sql("UPDATE channels SET enabled=false WHERE kind='web'")
        migrate_to(engine, "pg_0005", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("SELECT org_id,published,allowed_origins FROM assistants ORDER BY 1").all() == [
                ("a", True, ["https://example.com", "http://localhost:3000"]), ("b", False, [])]


class DeliveryCase(AssistantCase):
    """The delivery pipeline against a fake adapter registered under the test-only `slack` row."""

    def setUp(self):
        super().setUp()
        self.fake = FakeAdapter()
        self.deliveries = self.services.channel_deliveries
        self.enterContext(patch.dict(self.deliveries.adapters, {"slack": self.fake}))
        self.go_live()
        self.add_slack()

    def add_slack(self, org_id=None, **options):
        add_channel(self.database, self.services.settings.providers, org_id or self.org_id, **options)

    def receive(self, message=None, org_id=None):
        return self.services.channels.receive(org_id or self.org_id, "slack", message or inbound())

    def run_delivery(self, delivery_id, org_id=None):
        self.deliveries.execute(org_id or self.org_id, delivery_id)

    def deliver(self, message=None, org_id=None):
        delivery_id = self.receive(message, org_id)
        self.assertIsNotNone(delivery_id)
        self.run_delivery(delivery_id, org_id)
        return delivery_id

    def query(self, sql, *args):
        with self.database() as db:
            cursor = db.execute(sql, args)
            return cursor.fetchall() if cursor.description else []

    def delivery(self, delivery_id):
        return self.query("select status, reason, question, exchange_id from channel_deliveries where id = %s", delivery_id)[0]

    def count(self, table, org_id=None):
        return self.query(f"select count(*) from {table} where org_id = %s", org_id or self.org_id)[0][0]

    def model_calls(self):
        """The first model call of each answering turn: the one that ends with the visitor's question."""
        return [body for path, body in self.provider.requests
                if path.endswith("/chat/completions") and body["messages"][-1]["role"] == "user"]


class DeliveryTests(DeliveryCase):
    def test_an_allow_listed_message_is_answered_once_from_the_channels_release(self):
        self.query("update channels set release_pin = 1 where org_id = %s and kind = 'slack'", self.org_id)
        self.upload("second.md", b"Refunds take 5 days.")
        self.assertEqual(self.client.post(f"{self.base}/releases").json()["number"], 2)
        delivery_id = self.receive()
        self.publish_delivery.assert_called_once()
        self.assertEqual(self.publish_delivery.call_args.args[1:], (self.org_id, delivery_id))
        self.assertEqual(self.delivery(delivery_id), ("queued", None, "How long?", None))
        self.assertEqual((self.count("visitor_exchanges"), self.model_calls()), (0, []))

        self.run_delivery(delivery_id)
        status, reason, question, exchange_id = self.delivery(delivery_id)
        self.assertEqual((status, reason, question), ("sent", None, None), "the exchange holds the question now")
        (credentials, thread, text), = self.fake.sent
        self.assertEqual((credentials, thread), ({}, "T1"))
        self.assertIn("30 days", text)
        exchange = self.query("select id, channel, sender, release, question from visitor_exchanges where org_id = %s", self.org_id)
        self.assertEqual(exchange, [(exchange_id, "slack", "U1", 1, "How long?")], "pinned to release 1, not the latest")
        self.assertEqual(len(self.model_calls()), 1)

        page = self.client.get(f"{self.base}/visitors").json()
        self.assertEqual([(item["channel"], item["release"]) for item in page["items"]], [("slack", 1)])
        self.assertNotIn("U1", str(page))
        conversations = self.client.get(f"{self.base}/visitors/conversations").json()
        self.assertEqual([item["channel"] for item in conversations["items"]], ["slack"])
        self.assertEqual(self.services.usage.repository.engine.dialect.name, "postgresql")
        channels = {row[0] for row in self.query("select distinct channel from usage_attempts where org_id = %s", self.org_id)}
        self.assertIn("slack", channels)

    def test_a_follow_up_in_a_thread_continues_and_another_thread_is_independent(self):
        first = self.deliver(inbound("E1", text="How long are returns accepted?"))
        second = self.deliver(inbound("E2", text="And refunds?"))
        other = self.deliver(inbound("E3", thread="T2", text="Something else?"))
        rows = {key: self.query("select id, conversation_id, previous_exchange_id from visitor_exchanges where id = %s",
                                self.delivery(key)[3])[0] for key in (first, second, other)}
        self.assertEqual(rows[second][2], rows[first][0])
        self.assertEqual(rows[second][1], rows[first][1])
        self.assertIsNone(rows[other][2])
        self.assertNotEqual(rows[other][1], rows[first][1])
        history = [m["content"] for m in self.model_calls()[1]["messages"]]
        self.assertIn("How long are returns accepted?", history)
        self.assertNotIn("How long are returns accepted?", [m["content"] for m in self.model_calls()[2]["messages"]])

    def test_the_same_event_twice_is_one_delivery_one_exchange_and_one_reply(self):
        delivery_id = self.receive()
        self.assertIsNone(self.receive(), "a retry carries the same event id")
        self.assertEqual(self.publish_delivery.call_count, 1)
        self.run_delivery(delivery_id)
        self.run_delivery(delivery_id)
        self.assertEqual([self.count("channel_deliveries"), self.count("visitor_exchanges"), len(self.fake.sent)], [1, 1, 1])
        self.assertEqual(len(self.model_calls()), 1)

    def test_concurrent_receipt_of_the_same_event_inserts_once(self):
        barrier = Barrier(2)
        insert = DeliveryRepository.insert

        def meet_first(*args, **kwargs):
            barrier.wait(10)
            return insert(*args, **kwargs)

        with patch.object(DeliveryRepository, "insert", meet_first), ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda _: self.receive(), range(2)))
        self.assertEqual(sorted(result is None for result in results), [False, True])
        self.assertEqual(self.publish_delivery.call_count, 1)
        self.assertEqual(self.count("channel_deliveries"), 1)

    def test_concurrent_workers_claiming_one_delivery_answer_and_send_once(self):
        delivery_id = self.receive()
        barrier = Barrier(2)
        claim = DeliveryRepository.claim

        def meet_first(*args, **kwargs):
            barrier.wait(10)
            return claim(*args, **kwargs)

        with patch.object(DeliveryRepository, "claim", meet_first), ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda _: self.run_delivery(delivery_id), range(2)))
        self.assertEqual([self.count("visitor_exchanges"), len(self.fake.sent), len(self.model_calls())], [1, 1, 1])
        self.assertEqual(self.delivery(delivery_id)[0], "sent")

    def test_messages_the_channel_ignores_store_nothing_and_call_no_model(self):
        self.services.channels.sender_limit.limit = 1
        too_long = "x" * 1001
        ignored = [inbound("E2", sender="U9"), inbound("E3", bot=True), inbound("E4", text="  "),
                   inbound("E5", text=too_long)]
        for message in ignored:
            with self.subTest(sender=message.sender, bot=message.bot):
                self.assertIsNone(self.receive(message))
        self.assertIsNotNone(self.receive(inbound("E6")))
        self.assertIsNone(self.receive(inbound("E7")), "the sender is over the limit")
        self.assertEqual(self.count("channel_deliveries"), 1)
        self.assertEqual((self.publish_delivery.call_count, self.model_calls()), (1, []))

    def test_a_disabled_channel_an_empty_allow_list_or_no_row_ignores_messages(self):
        self.query("update channels set enabled = false where org_id = %s and kind = 'slack'", self.org_id)
        self.assertIsNone(self.receive())
        self.query("update channels set enabled = true, config = '{\"allowed_users\": []}' where kind = 'slack'")
        self.assertIsNone(self.receive())
        self.assertIsNone(self.services.channels.receive(self.org_id, "web", inbound()))
        self.assertIsNone(self.services.channels.receive("unknown", "slack", inbound()))
        self.assertEqual((self.count("channel_deliveries"), self.model_calls()), (0, []))

    def test_a_channel_with_no_release_ignores_messages(self):
        self.query("delete from releases where org_id = %s", self.org_id)
        self.assertIsNone(self.receive())
        self.assertEqual((self.count("channel_deliveries"), self.model_calls()), (0, []))

    def test_a_channel_turned_off_or_without_a_release_before_the_answer_fails_safely(self):
        for change in ("update channels set enabled = false where org_id = %s and kind = 'slack'",
                       "delete from releases where org_id = %s"):
            with self.subTest(change=change):
                delivery_id = self.receive(inbound(change[:12]))
                self.query(change, self.org_id)
                self.run_delivery(delivery_id)
                self.assertEqual(self.delivery(delivery_id), ("failed", UNAVAILABLE, None, None))
                self.query("update channels set enabled = true where kind = 'slack'")
        self.assertEqual((self.model_calls(), self.fake.attempts, self.count("visitor_exchanges")), ([], 0, 0))

    def test_a_crash_after_sending_begins_fails_the_row_and_never_resends(self):
        delivery_id = self.receive()
        self.fake.outcome = SystemExit("the process died")
        with self.assertRaises(SystemExit):
            self.run_delivery(delivery_id)
        self.assertEqual(self.delivery(delivery_id)[0], "sending")
        self.fake.outcome = None
        self.publish_delivery.reset_mock()
        self.deliveries.recover(self.org_id)
        status, reason, *_ = self.delivery(delivery_id)
        self.assertEqual((status, reason), ("failed", UNKNOWN_OUTCOME))
        self.run_delivery(delivery_id)
        self.assertEqual((self.fake.sent, self.fake.attempts, self.publish_delivery.call_count), ([], 1, 0))

    def test_recovery_redispatches_queued_rows_and_fails_stale_answers_only(self):
        queued = self.receive(inbound("E1"))
        stale, fresh = (self.receive(inbound(name)) for name in ("E2", "E3"))
        old = (datetime.now(timezone.utc) - timedelta(seconds=TURN_SECONDS + 5)).isoformat()
        self.query("update channel_deliveries set status = 'answering', updated_at = %s where id = %s", old, stale)
        self.query("update channel_deliveries set status = 'answering', updated_at = %s where id = %s",
                   datetime.now(timezone.utc).isoformat(), fresh)
        self.publish_delivery.reset_mock()
        self.deliveries.recover(self.org_id)
        self.assertEqual([self.delivery(item)[:2] for item in (queued, stale, fresh)],
                         [("queued", None), ("failed", INTERRUPTED), ("answering", None)])
        self.assertEqual([call.args[1:] for call in self.publish_delivery.call_args_list], [(self.org_id, queued)])
        self.assertEqual(self.delivery(stale)[2], None, "a failed delivery keeps no question text")

    def test_a_queue_outage_fails_the_row_without_reaching_the_provider(self):
        self.publish_delivery.side_effect = OSError("private-queue-sentinel")
        with self.assertLogs(level="WARNING") as logs:
            delivery_id = self.receive()
        self.assertEqual(self.delivery(delivery_id)[:2], ("failed", "The reply queue was unavailable."))
        self.assertNotIn("private-queue-sentinel", str(logs.output))

    def test_a_refused_reply_fails_with_the_adapters_safe_text_and_nothing_else(self):
        self.fake.outcome = ServiceError(502, "Slack refused the reply.")
        delivery_id = self.deliver()
        self.assertEqual(self.delivery(delivery_id)[:2], ("failed", "Slack refused the reply."))
        self.fake.outcome = RuntimeError("xoxb-private-sentinel")
        with self.assertLogs(level="WARNING") as logs:
            delivery_id = self.deliver(inbound("E2"))
        status, reason, *_ = self.delivery(delivery_id)
        self.assertEqual(status, "failed")
        self.assertNotIn("xoxb-private-sentinel", reason + str(logs.output))
        self.assertEqual(self.count("visitor_exchanges"), 2, "the answer is kept even though the reply failed")

    def test_a_kind_without_an_adapter_cannot_deliver(self):
        delivery_id = self.receive()
        with patch.dict(self.deliveries.adapters, clear=True):
            self.run_delivery(delivery_id)
        self.assertEqual(self.delivery(delivery_id)[:2], ("failed", "This channel is not available."))
        self.assertEqual(self.model_calls(), [])

    def test_credentials_are_decrypted_only_to_send_and_never_returned(self):
        self.query("delete from channels where kind = 'slack'")
        self.add_slack(secret={"token": "xoxb-private-sentinel"})
        self.deliver()
        self.assertEqual(self.fake.sent[0][0], {"token": "xoxb-private-sentinel"})
        self.assertNotIn("xoxb-private-sentinel", self.client.get(f"{self.base}/channels").text)
        self.assertNotIn("xoxb-private-sentinel", self.client.get(f"{self.base}/visitors").text)
        self.assertNotIn("xoxb-private-sentinel", str(self.query("select * from channel_deliveries")))
        self.assertNotIn("xoxb-private-sentinel", str(self.query("select secret from channels where kind = 'slack'")))

    def test_purge_removes_expired_exchanges_and_deliveries_only(self):
        old, new = self.deliver(inbound("E1")), self.deliver(inbound("E2", thread="T2"))
        long_ago = (datetime.now(timezone.utc) - timedelta(days=40)).isoformat()
        self.query("update visitor_exchanges set created_at = %s where id = %s", long_ago, self.delivery(old)[3])
        self.query("update channel_deliveries set created_at = %s where id = %s", long_ago, old)
        self.services.visitors.history.purge(self.org_id, 30)
        self.assertEqual([row[0] for row in self.query("select id from channel_deliveries")], [new])
        self.assertEqual([row[0] for row in self.query("select id from visitor_exchanges")], [self.delivery(new)[3]])

    def test_the_formatting_line_is_only_in_that_channels_prompt(self):
        system = lambda: self.provider.requests[-1][1]["messages"][0]["content"]
        line = CHANNEL_FORMATTING["slack"]
        self.deliver()
        self.assertIn(line, system())
        self.client.post(f"{self.public()}/chat", json={"question": "How long?"})
        self.assertNotIn(line, system())
        self.assertEqual(self.respond(self.create_key()["key"]).status_code, 200)
        self.assertNotIn(line, system())
        self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "draft"})
        self.assertNotIn(line, system())
        evaluation = Turn(self.org_id, Target.draft(), self.services.releases.pipeline(self.org_id, Target.draft()), None,
                          None, self.services.rag.retrieval, evaluation=True)
        self.assertNotIn(line, RagService.system_prompt(ToolRegistry(evaluation, self.services.tools, "")))

    def test_two_organizations_with_the_same_sender_and_event_ids_never_share_anything(self):
        other = self.create_org("Globex")
        self.go_live(other)
        self.add_slack(other)
        mine = self.deliver(inbound("E1", text="Acme question?"))
        theirs = self.deliver(inbound("E1", text="Globex question?"), other)
        self.assertNotEqual(mine, theirs)
        self.deliver(inbound("E2", text="Globex follow-up?"), other)
        follow_up = self.model_calls()[-1]["messages"]
        self.assertIn("Globex question?", [m["content"] for m in follow_up])
        self.assertNotIn("Acme question?", [m["content"] for m in follow_up])
        self.assertEqual([self.count("channel_deliveries", org) for org in (self.org_id, other)], [1, 2])
        self.assertEqual([self.count("visitor_exchanges", org) for org in (self.org_id, other)], [1, 2])
        self.assertEqual(self.deliveries.repository.queued_ids(self.org_id), [])
        with self.assertRaises(ServiceError):
            self.deliveries.repository.get(other, mine)

    def test_visitor_lists_run_the_same_queries_for_one_row_and_a_full_page(self):
        statements = []

        def count(*args):
            statements.append(args[2])

        event.listen(self.services.engine, "before_cursor_execute", count)
        self.addCleanup(event.remove, self.services.engine, "before_cursor_execute", count)

        def measure():
            sizes = []
            for path in ("/visitors?limit=50", "/visitors/conversations?limit=50"):
                statements.clear()
                self.assertEqual(self.client.get(self.base + path).status_code, 200)
                sizes.append(len(statements))
            return sizes

        self.deliver()
        one = measure()
        with self.database() as db:
            db.execute("""
                insert into visitor_exchanges (org_id, id, conversation_id, release, question, answer, status, sources,
                                               channel, sender, created_at)
                select %s, 'x' || n, 'c' || n, 1, 'q', 'a', 'answered', '[]'::json,
                       (array['web', 'api', 'slack'])[1 + n %% 3], 'U1', now()::text from generate_series(1, 60) n
            """, (self.org_id,))
        self.assertEqual(measure(), one)
        page = self.client.get(f"{self.base}/visitors?limit=50").json()
        self.assertEqual({item["channel"] for item in page["items"]}, {"web", "api", "slack"})


def test_populated_database_upgrades_to_deliveries_and_downgrades_back():
    from postgres import test_schema as isolated_schema

    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0007")
        with engine.begin() as db:
            db.exec_driver_sql("""
                INSERT INTO organizations (id,name,created_at,updated_at,last_release_number)
                  VALUES ('a','Alpha','t','t',1), ('b','Beta','t','t',0);
                INSERT INTO visitor_exchanges (id,conversation_id,release,question,answer,status,sources,created_at,org_id)
                  VALUES ('x1','x1',1,'q1','a1','answered','[]','t','a'), ('x2','x1',1,'q2','a2','no_answer','[]','t','a'),
                         ('y1','y1',1,'q3','a3','answered','[]','t','b')
            """)
        migrate_to(engine, "head")
        with engine.begin() as db:
            assert db.exec_driver_sql("SELECT id, channel, sender FROM visitor_exchanges ORDER BY 1").all() == [
                ("x1", "web", None), ("x2", "web", None), ("y1", "web", None)]
            db.exec_driver_sql("""
                INSERT INTO channel_deliveries (id,channel_kind,external_id,thread_key,sender,question,exchange_id,status,
                                                created_at,updated_at,org_id)
                  VALUES ('d1','slack','E1','T1','U1',NULL,'x1','sent','t','t','a'),
                         ('d2','slack','E1','T1','U1','q','y1','queued','t','t','b')
            """)
            db.exec_driver_sql("""
                INSERT INTO channel_deliveries (id,channel_kind,external_id,thread_key,sender,status,created_at,updated_at,org_id)
                  VALUES ('d3','slack','E1','T1','U1','queued','t','t','a') ON CONFLICT DO NOTHING
            """)
            assert db.exec_driver_sql("SELECT count(*) FROM channel_deliveries").scalar() == 2, "unique per org and event id"
            db.exec_driver_sql("DELETE FROM visitor_exchanges WHERE id = 'x1'")
            assert db.exec_driver_sql("SELECT exchange_id FROM channel_deliveries WHERE id = 'd1'").scalar() is None
        migrate_to(engine, "pg_0007", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("SELECT to_regclass('channel_deliveries')").scalar() is None
            columns = {r[0] for r in db.exec_driver_sql(
                "SELECT column_name FROM information_schema.columns WHERE table_name='visitor_exchanges' "
                "AND table_schema=current_schema()")}
            assert {"channel", "sender"}.isdisjoint(columns)
            assert db.exec_driver_sql("SELECT count(*) FROM visitor_exchanges").scalar() == 2
        migrate_to(engine, "head")
        with engine.connect() as db:
            assert {row[0] for row in db.exec_driver_sql("SELECT channel FROM visitor_exchanges")} == {"web"}
