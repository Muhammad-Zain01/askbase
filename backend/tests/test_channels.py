"""Channels: each door to the assistant has its own switch, and a closed door answers nothing."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
from unittest.mock import patch

from sqlalchemy import event

from app.core.errors import ServiceError
from app.repositories.channel_repository import INTERRUPTED, UNKNOWN_OUTCOME, DeliveryRepository
from app.core.target import Target
from app.services.agent_service import AgentService
from app.tools.practice import ToolTest
from app.tools.prompts import CHANNEL_FORMATTING, NO_SOURCE_LIST, SOURCE_LIST
from app.tools.registry import ToolRegistry
from app.tools.runtime import Turn
from channel_fixture import FakeAdapter, add_channel, inbound, restart_worker
from postgres import migrate_to
from support import chat_result
from test_assistant import UNAVAILABLE, AssistantCase
from tests.version_names import named


class ChannelSettingsTests(AssistantCase):
    def channels(self, org_id=None):
        response = self.client.get(f"{self.base_of(org_id or self.org_id)}/channels")
        self.assertEqual(response.status_code, 200, response.text)
        return {item["kind"]: item for item in response.json()}

    def test_a_channel_cannot_be_turned_on_before_a_snapshot_exists(self):
        response = self.client.patch(self.channel_url("web"), json={"enabled": True})
        self.assertEqual((response.status_code, response.json()["detail"]),
                         (409, "Publish a version before turning a channel on."))
        self.assertFalse(self.channels()["web"]["enabled"])
        self.upload()
        self.client.post(f"{self.base}/versions", json=named())
        body = self.client.patch(self.channel_url("web"), json={"enabled": True}).json()
        self.assertEqual((body["enabled"], body["status"]), (True, "connected"))
        self.assertEqual(self.client.patch(self.channel_url("web"), json={"enabled": False}).json()["status"], "off")

    def test_origins_are_normalized_deduplicated_and_kept_when_the_channel_toggles(self):
        self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).raise_for_status()
        response = self.client.patch(self.channel_url("widget"), json={"config": {"allowed_origins": [
            "https://Example.com/", "https://example.com", "http://localhost:3000", " https://shop.example.com:8443 "]}})
        self.assertEqual(response.status_code, 200, response.text)
        origins = ["https://example.com", "http://localhost:3000", "https://shop.example.com:8443"]
        self.assertEqual(response.json()["config"], {"allowed_origins": origins, "welcome": "", "autofocus": True})
        self.go_live()
        for enabled in (True, False):
            self.client.patch(self.channel_url("widget"), json={"enabled": enabled}).raise_for_status()
        self.assertEqual(self.channels()["widget"]["config"]["allowed_origins"], origins)

    def test_bad_settings_are_refused_and_change_nothing(self):
        self.client.post(f"{self.base}/channels", json={"kind": "widget", "name": "Shop"}).raise_for_status()
        too_many = [f"https://site{n}.example.com" for n in range(21)]
        add_channel(self.database, self.services.settings.providers, self.org_id)
        slack = self.channels()["slack"]["config"]
        for kind, change in [
            ("widget", {"config": {"allowed_origins": ["*"]}}), ("widget", {"config": {"allowed_origins": ["example.com"]}}),
            ("widget", {"config": {"allowed_origins": ["ftp://example.com"]}}),
            ("widget", {"config": {"allowed_origins": ["https://example.com/chat"]}}),
            ("widget", {"config": {"allowed_origins": ["https://user@example.com"]}}),
            ("widget", {"config": {"allowed_origins": ["https://example.com:99999"]}}),
            ("widget", {"config": {"allowed_origins": too_many}}), ("web", {"config": {"other": 1}}),
            ("widget", {"config": {"allowed_origins": ["https://example.org https://other.example"]}}),
            ("widget", {"config": {"autofocus": "yes"}}), ("widget", {"config": {"welcome": "a" * 161}}),
            ("widget", {"config": {"title": "Hosted"}}), ("web", {"config": {"allowed_origins": []}}),
            ("api", {"config": {"allowed_origins": []}}), ("web", {"enabled": None}), ("web", {"config": None}),
            ("web", {"unknown": 1}), ("slack", {"config": {"allowed_users": ["u1"]}}),
        ]:
            with self.subTest(kind=kind, change=change):
                self.assertEqual(self.client.patch(self.channel_url(kind), json=change).status_code, 422)
        self.assertEqual((self.channels()["web"]["config"], self.channels()["slack"]["config"]),
                         ({"title": ""}, slack))
        self.assertEqual(self.client.patch(f"{self.base}/channels/nothing", json={"enabled": False}).status_code, 404)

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
        self.client.patch(self.channel_url("web", other), json={"config": {"title": "Globex"}}).raise_for_status()
        self.share(False, other)
        self.assertEqual(self.channels()["web"]["config"], {"title": ""})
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

    def test_a_removed_channel_closes_its_door_and_can_be_added_back_with_defaults(self):
        self.go_live()
        key = self.create_key()["key"]
        self.client.patch(self.channel_url("web"), json={"config": {"title": "First"}}).raise_for_status()
        for kind in ("web", "api"):
            self.assertEqual(self.client.delete(self.channel_url(kind)).status_code, 204, kind)
            self.assertEqual(self.client.delete(self.channel_url(kind)).status_code, 404, kind)
        self.assertEqual(self.channels(), {})
        with self.database() as db:
            keys = db.execute("select count(*) from api_keys where org_id = %s", (self.org_id,)).fetchone()[0]
        self.assertEqual(keys, 0, "the API channel's keys go with it")
        self.assertEqual(self.respond(key).status_code, 401)
        self.assertEqual(self.client.get(self.public()).status_code, 404)
        self.assertEqual(self.client.post(f"{self.channel_url('api')}/keys", json={"name": "x"}).status_code, 404)
        self.assertEqual(self.client.get(f"{self.base}/dashboard?days=7").json()["serving"], [])
        for kind, name in (("web", "Web chat"), ("api", "API")):
            added = self.client.post(f"{self.base}/channels", json={"kind": kind, "name": name})
            self.assertEqual((added.status_code, added.json()["enabled"], added.json()["status"]), (201, False, "off"))
            self.assertEqual(self.client.post(f"{self.base}/channels", json={"kind": kind, "name": name}).status_code, 409,
                             "a name is used once in an organization")
        self.assertEqual(self.channels()["web"]["config"], {"title": ""})
        self.assertEqual(self.channels()["api"]["keys"], [])
        self.assertEqual(self.respond(key).status_code, 401, "a removed key never comes back")

    def test_slack_cannot_be_added_without_credentials_and_unknown_kinds_are_refused(self):
        self.assertEqual(self.client.post(self.channel_url("slack")).status_code, 422)
        for kind in ("email", "slack", "gmail"):
            added = self.client.post(f"{self.base}/channels", json={"kind": kind, "name": "Mail"})
            self.assertEqual(added.status_code, 422, "only Web chat, Widget and API are added without credentials")
        self.assertEqual(self.client.delete(self.channel_url("email")).status_code, 404)
        self.assertEqual(self.client.delete(self.channel_url("slack")).status_code, 404)
        self.assertEqual(list(self.channels()), ["web", "api"])

    def test_removing_a_channel_in_one_organization_leaves_the_other_untouched(self):
        other = self.create_org("Globex")
        self.go_live()
        self.go_live(other)
        theirs = self.create_key("Globex key", org_id=other)
        self.assertEqual(self.client.delete(self.channel_url("api")).status_code, 204)
        self.assertEqual(self.client.delete(self.channel_url("web")).status_code, 204)
        self.assertEqual(list(self.channels()), [])
        self.assertEqual(list(self.channels(other)), ["web", "api"])
        self.assertEqual([k["id"] for k in self.channels(other)["api"]["keys"]], [theirs["id"]])
        self.assertEqual(self.respond(theirs["key"]).status_code, 200)
        self.assertEqual(self.client.get(self.public(other)).status_code, 200)
        url = self.channel_url("web", other)
        self.client.cookies.clear()
        self.assertEqual(self.client.delete(url).status_code, 401)
        self.assertEqual(self.client.patch(url, json={"enabled": False}).status_code, 401)
        self.assertEqual(self.client.post(f"{self.base_of(other)}/channels", json={"kind": "web", "name": "Two"}).status_code, 401)

    def test_without_a_version_every_channel_answers_not_available(self):
        self.go_live()
        key = self.create_key()["key"]
        with self.database() as db:
            db.execute("delete from versions where org_id = %s", (self.org_id,))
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
        with self.database() as db:
            db.execute("""INSERT INTO channels (org_id,id,kind,name,enabled,config,state,updated_at,legacy_embed_id)
                          SELECT org_id,md5(id),'widget','Web chat · Widget',enabled,
                            '{"allowed_origins":[],"welcome":"","autofocus":true}','{}',updated_at,id
                          FROM channels WHERE kind='web'""")
        self.client.patch(self.channel_url("widget"), json={"config": {"allowed_origins": origins}}).raise_for_status()
        before = self.rows()
        migrate_to(self.engine, "pg_0005", downgrade=True)
        with self.database() as db:
            assert db.execute("select to_regclass('channels')").fetchone() == (None,)
            old = db.execute("select org_id, published, allowed_origins from assistants order by org_id").fetchall()
        self.assertEqual(sorted(old), sorted([(self.org_id, True, origins), (other, False, [])]))
        migrate_to(self.engine, "head")
        after = self.rows()
        self.assertEqual([row[1:] for row in after if row[0] == self.org_id],
                         [("api", True, {}), ("web", True, {"title": ""}),
                          ("widget", True, {"allowed_origins": origins, "welcome": "", "autofocus": True})])
        self.assertEqual([row[1:] for row in after if row[0] == other],
                         [("api", False, {}), ("web", False, {"title": ""}),
                          ("widget", False, {"allowed_origins": [], "welcome": "", "autofocus": True})])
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
                INSERT INTO organizations (id,name,created_at,updated_at,last_version_number)
                  VALUES ('a','Alpha','t','t',1), ('b','Beta','t','t',0);
                INSERT INTO assistants (org_id,instructions,chat_model,top_k,published,show_sources,allowed_origins,
                  history_retention_days,updated_at) VALUES
                  ('a','Hi',NULL,5,true,true,'["https://example.com","http://localhost:3000"]',30,'u1'),
                  ('b','',NULL,5,false,true,'[]',90,'u2');
                INSERT INTO api_keys (id,name,prefix,digest,created_at,org_id) VALUES ('k','Key','ab_1','d','t','a'),
                  ('k2','Key','ab_2','d2','t','b');
                INSERT INTO visitor_exchanges (id,conversation_id,version,question,answer,status,sources,created_at,org_id)
                  VALUES ('x1','x1',1,'q1','a1','answered','[]','t','a'), ('x2','x1',1,'q2','a2','no_answer','[]','t','a'),
                         ('y1','y1',1,'q3','a3','answered','[]','t','b')
            """)
        migrate_to(engine, "pg_0008")
        with engine.begin() as db:
            rows = db.exec_driver_sql(
                "SELECT org_id,kind,name,instructions,enabled,version_pin,config,secret,state FROM channels ORDER BY 1,2").all()
            assert rows == [
                ("a", "api", "API", "", True, None, {}, None, {}),
                ("a", "web", "Web chat", "", True, None, {"allowed_origins": ["https://example.com", "http://localhost:3000"]},
                 None, {}),
                ("b", "api", "API", "", False, None, {}, None, {}),
                ("b", "web", "Web chat", "", False, None, {"allowed_origins": []}, None, {})]
            assert len({r[0] for r in db.exec_driver_sql("SELECT id FROM channels").all()}) == 4
            columns = {r[0] for r in db.exec_driver_sql(
                "SELECT column_name FROM information_schema.columns WHERE table_name='assistants' AND table_schema=current_schema()")}
            assert {"published", "allowed_origins"}.isdisjoint(columns) and "instructions" in columns
            assert db.exec_driver_sql("""
                SELECT k.id, c.org_id, c.kind FROM api_keys k JOIN channels c ON c.id = k.channel_id ORDER BY 1
            """).all() == [("k", "a", "api"), ("k2", "b", "api")]
            assert db.exec_driver_sql("""
                SELECT e.id, e.channel_kind, c.org_id, c.kind, e.sender FROM visitor_exchanges e
                JOIN channels c ON c.id = e.channel_id ORDER BY 1
            """).all() == [("x1", "web", "a", "web", None), ("x2", "web", "a", "web", None), ("y1", "web", "b", "web", None)]
            web = db.exec_driver_sql("SELECT id FROM channels WHERE org_id = 'a' AND kind = 'web'").scalar()
            api = db.exec_driver_sql("SELECT id FROM channels WHERE org_id = 'a' AND kind = 'api'").scalar()
            beta = db.exec_driver_sql("SELECT id FROM channels WHERE org_id = 'b' AND kind = 'web'").scalar()
            db.exec_driver_sql("""
                INSERT INTO channel_deliveries (id,channel_id,external_id,thread_key,sender,question,exchange_id,status,
                                                created_at,updated_at,org_id)
                  VALUES ('d1',%s,'E1','T1','U1',NULL,'x1','sent','t','t','a'),
                         ('d2',%s,'E1','T1','U1','q','y1','queued','t','t','b')
            """ % (f"'{web}'", f"'{beta}'"))
            db.exec_driver_sql(f"""
                INSERT INTO channel_deliveries (id,channel_id,external_id,thread_key,sender,status,created_at,updated_at,org_id)
                  VALUES ('d3','{web}','E1','T1','U1','queued','t','t','a') ON CONFLICT DO NOTHING
            """)
            assert db.exec_driver_sql("SELECT count(*) FROM channel_deliveries").scalar() == 2, \
                "unique per organization, channel and event id"
            db.exec_driver_sql(f"""
                INSERT INTO channel_deliveries (id,channel_id,external_id,thread_key,sender,status,created_at,updated_at,org_id)
                  VALUES ('d4','{api}','E1','T1','U1','queued','t','t','a')
            """)
            assert db.exec_driver_sql("SELECT count(*) FROM channel_deliveries").scalar() == 3, "another channel, same event id"
            db.exec_driver_sql("DELETE FROM visitor_exchanges WHERE id = 'x1'")
            assert db.exec_driver_sql("SELECT exchange_id FROM channel_deliveries WHERE id = 'd1'").scalar() is None
            db.exec_driver_sql(f"DELETE FROM channels WHERE id = '{api}'")
            assert db.exec_driver_sql("SELECT count(*) FROM api_keys WHERE org_id = 'a'").scalar() == 0, "keys go with the channel"
            assert db.exec_driver_sql("SELECT id FROM channel_deliveries WHERE org_id = 'a' ORDER BY 1").all() == [("d1",)]
            db.exec_driver_sql(f"DELETE FROM channels WHERE id = '{web}'")
            assert db.exec_driver_sql("SELECT id, channel_kind, channel_id FROM visitor_exchanges WHERE id = 'x2'").all() == [
                ("x2", "web", None)], "a removed channel's conversations keep their kind"
            assert db.exec_driver_sql("SELECT count(*) FROM channel_deliveries WHERE org_id = 'a'").scalar() == 0
        with engine.begin() as db:  # The old single switch was on when any of its two doors was.
            db.exec_driver_sql("UPDATE channels SET enabled=false WHERE org_id = 'b'")
        migrate_to(engine, "pg_0005", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("SELECT to_regclass('channel_deliveries')").scalar() is None
            assert db.exec_driver_sql("SELECT to_regclass('channels')").scalar() is None
            assert db.exec_driver_sql("SELECT org_id,published,allowed_origins FROM assistants ORDER BY 1").all() == [
                ("a", False, []), ("b", False, [])]
            columns = {r[0] for r in db.exec_driver_sql(
                "SELECT column_name FROM information_schema.columns WHERE table_name='visitor_exchanges' "
                "AND table_schema=current_schema()")}
            assert {"channel_kind", "channel_id", "sender"}.isdisjoint(columns)
            assert db.exec_driver_sql("SELECT count(*) FROM visitor_exchanges").scalar() == 2
        migrate_to(engine, "head")
        with engine.connect() as db:
            assert {row[0] for row in db.exec_driver_sql("SELECT channel_kind FROM visitor_exchanges")} == {"web"}
            assert db.exec_driver_sql("SELECT count(*) FROM channels").scalar() == 6


class DeliveryCase(AssistantCase):
    """The delivery pipeline against a fake adapter registered under the test-only `slack` row."""

    def setUp(self):
        super().setUp()
        self.fake = FakeAdapter()
        self.deliveries = self.services.channel_deliveries
        self.enterContext(patch.dict(self.deliveries.adapters, {"slack": self.fake}))
        self.go_live()
        self.slacks = {}
        self.add_slack()

    def add_slack(self, org_id=None, **options):
        """Adds a test-only Slack row and returns its id. The first one of an organization is the default target."""
        org_id = org_id or self.org_id
        channel_id = add_channel(self.database, self.services.settings.providers, org_id, **options)
        self.slacks.setdefault(org_id, channel_id)
        return channel_id

    def receive(self, message=None, org_id=None, channel_id=None):
        org_id = org_id or self.org_id
        return self.services.channels.receive(org_id, channel_id or self.slacks[org_id], message or inbound())

    def run_delivery(self, delivery_id, org_id=None):
        self.deliveries.execute(org_id or self.org_id, delivery_id)

    def deliver(self, message=None, org_id=None, channel_id=None):
        delivery_id = self.receive(message, org_id, channel_id)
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
    def test_conversations_marks_a_reply_that_failed_and_one_that_may_not_have_arrived(self):
        self.fake.outcome = ServiceError(502, "Slack rejected the reply.")
        failed = self.deliver()
        self.fake.outcome = None
        fine = self.deliver(inbound("E2", thread="T2"))
        shown = lambda item: tuple(self.client.get(f"{self.base}/visitors/{item}").json()[key] for key in ("delivery_failed", "delivery_reason"))
        self.assertEqual((shown(failed), shown(fine)), ((True, "Slack rejected the reply."), (False, None)))
        self.query("update channel_deliveries set status = 'sending' where id = %s", fine)
        restart_worker(self.deliveries, self.org_id)
        self.assertEqual(shown(fine), (True, UNKNOWN_OUTCOME))

    def test_an_allow_listed_message_is_answered_once_from_the_channels_version(self):
        self.query("update channels set version_pin = 1 where org_id = %s and kind = 'slack'", self.org_id)
        self.upload("second.md", b"Refunds take 5 days.")
        self.assertEqual(self.client.post(f"{self.base}/versions", json=named()).json()["number"], 2)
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
        exchange = self.query("select id, channel_kind, channel_id, sender, version, question from visitor_exchanges "
                              "where org_id = %s", self.org_id)
        self.assertEqual(exchange, [(exchange_id, "slack", self.slacks[self.org_id], "U1", 1, "How long?")],
                         "pinned to version 1, not the latest")
        self.assertEqual(len(self.model_calls()), 1)

        page = self.client.get(f"{self.base}/visitors").json()
        self.assertEqual([(item["channel_kind"], item["channel_name"], item["version"]) for item in page["items"]],
                         [("slack", "Slack", 1)])
        self.assertNotIn("U1", str(page))
        conversations = self.client.get(f"{self.base}/visitors/conversations").json()
        self.assertEqual([item["channel_kind"] for item in conversations["items"]], ["slack"])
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

    def test_a_disabled_channel_or_no_row_ignores_messages(self):
        self.query("update channels set enabled = false where org_id = %s and kind = 'slack'", self.org_id)
        self.assertIsNone(self.receive())
        self.assertIsNone(self.services.channels.receive(self.org_id, self.channel_id("web"), inbound()),
                          "a kind with no adapter queues nothing")
        self.assertIsNone(self.services.channels.receive(self.org_id, "unknown", inbound()))
        self.assertIsNone(self.services.channels.receive("unknown", self.slacks[self.org_id], inbound()),
                          "another organization's id is never a channel of this one")
        self.assertEqual((self.count("channel_deliveries"), self.model_calls()), (0, []))

    def test_a_channel_with_no_version_ignores_messages(self):
        self.query("delete from versions where org_id = %s", self.org_id)
        self.assertIsNone(self.receive())
        self.assertEqual((self.count("channel_deliveries"), self.model_calls()), (0, []))

    def test_a_channel_turned_off_or_without_a_version_before_the_answer_fails_safely(self):
        for change, reason in (
            ("update channels set enabled = false where org_id = %s and kind = 'slack'", "This channel is not available."),
            ("delete from versions where org_id = %s", UNAVAILABLE),
        ):
            with self.subTest(change=change):
                delivery_id = self.receive(inbound(change[:12]))
                self.assertIsNotNone(delivery_id)
                self.query(change, self.org_id)
                self.run_delivery(delivery_id)
                self.query("update channels set enabled = true where kind = 'slack'")
                self.assertEqual(self.delivery(delivery_id), ("failed", reason, None, None))
        self.assertEqual((self.model_calls(), self.fake.attempts, self.count("visitor_exchanges")), ([], 0, 0))

    def test_a_crash_after_sending_begins_fails_the_row_and_never_resends(self):
        delivery_id = self.receive()
        self.fake.outcome = SystemExit("the process died")
        with self.assertRaises(SystemExit):
            self.run_delivery(delivery_id)
        self.assertEqual(self.delivery(delivery_id)[0], "sending")
        self.fake.outcome = None
        self.publish_delivery.reset_mock()
        restart_worker(self.deliveries, self.org_id)
        status, reason, *_ = self.delivery(delivery_id)
        self.assertEqual((status, reason), ("failed", UNKNOWN_OUTCOME))
        self.run_delivery(delivery_id)
        self.assertEqual((self.fake.sent, self.fake.attempts, self.publish_delivery.call_count), ([], 1, 0))

    def test_recovery_queues_an_interrupted_answer_once_and_leaves_this_workers_rows_alone(self):
        queued, first, second, current = (self.receive(inbound(name)) for name in ("E1", "E2", "E3", "E4"))
        before = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        after = (datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat()
        for row, attempts, touched in ((first, 1, before), (second, 2, before), (current, 1, after)):
            self.query("update channel_deliveries set status = 'answering', attempts = %s, updated_at = %s where id = %s",
                       attempts, touched, row)
        self.publish_delivery.reset_mock()
        restart_worker(self.deliveries, self.org_id)
        self.assertEqual([self.delivery(item)[:2] for item in (queued, first, second, current)],
                         [("queued", None), ("queued", None), ("failed", INTERRUPTED), ("answering", None)])
        self.assertEqual({call.args[2] for call in self.publish_delivery.call_args_list}, {queued, first})
        self.assertEqual([self.delivery(item)[2] is None for item in (first, second)], [False, True],
                         "only a failed delivery drops the question")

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
        self.slacks.clear()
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
        evaluation = Turn(self.org_id, Target.draft(), self.services.versions.pipeline(self.org_id, Target.draft()), None,
                          self.services.agent.retrieval, testing=ToolTest())
        self.assertNotIn(line, AgentService.system_prompt(ToolRegistry(evaluation, self.services.tools, "")))

    def test_a_source_list_is_asked_for_only_while_the_organization_shows_sources(self):
        system = lambda: self.provider.requests[-1][1]["messages"][0]["content"]
        other = self.create_org("Globex")
        self.go_live(other)
        self.add_slack(other)
        self.client.patch(f"{self.base}/assistant", json={"show_sources": False}).raise_for_status()
        hidden = self.deliver(inbound("E1"))
        self.assertIn(NO_SOURCE_LIST, system())
        self.assertNotIn(SOURCE_LIST["slack"], system())
        self.assertNotIn("[1]", self.fake.sent[-1][2])
        exchange = self.delivery(hidden)[3]
        self.assertTrue(self.query("select sources from visitor_exchanges where id = %s", exchange)[0][0])
        self.deliver(inbound("E2"), other)
        self.assertIn(SOURCE_LIST["slack"], system())
        self.assertNotIn(NO_SOURCE_LIST, system())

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
                insert into visitor_exchanges (org_id, id, conversation_id, version, question, answer, status, sources,
                                               channel_kind, sender, created_at)
                select %s, 'x' || n, 'c' || n, 1, 'q', 'a', 'answered', '[]'::json,
                       (array['web', 'api', 'slack'])[1 + n %% 3], 'U1', now()::text from generate_series(1, 60) n
            """, (self.org_id,))
        self.assertEqual(measure(), one)
        page = self.client.get(f"{self.base}/visitors?limit=50").json()
        self.assertEqual({item["channel_kind"] for item in page["items"]}, {"web", "api", "slack"})
