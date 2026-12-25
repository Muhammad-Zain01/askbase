"""API keys: what one can reach, who may manage them, and what is recorded about their use."""
import logging
import re
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.routing import APIRoute
from sqlalchemy import event
from sqlalchemy.exc import OperationalError

from app.dependencies import current_user
from tests.support import OWNER_EMAIL
from test_assistant import AssistantCase
from test_auth import AuthCase

# Every route a visitor, a provider or an API key reaches without signing in. A new one must be added here on purpose.
OPEN = {
    ("GET", "/a/{channel_id}"), ("GET", "/{path:path}"), ("GET", "/api/v1/auth/status"), ("POST", "/api/v1/auth/login"), ("POST", "/api/v1/auth/logout"),
    ("POST", "/api/v1/auth/register"), ("GET", "/api/v1/auth/setup-options"), ("POST", "/api/v1/auth/setup-test"),
    ("GET", "/api/v1/channels/{channel_id}/webhook"), ("POST", "/api/v1/channels/{channel_id}/webhook"),
    ("GET", "/api/v1/public/{surface}/{channel_id}"), ("GET", "/api/v1/public/widgets/{channel_id}/launcher"),
    ("POST", "/api/v1/public/{surface}/{channel_id}/chat"),
    ("POST", "/api/v1/public/{surface}/{channel_id}/answers/{exchange_id}/presence"),
    ("POST", "/api/v1/public/{surface}/{channel_id}/answers/{exchange_id}/feedback"),
    ("POST", "/api/v1/public/channels/{channel_id}/openai/v1/chat/completions"),
    ("POST", "/api/v1/public/channels/{channel_id}/openai/v1/responses"),
}
KEYED_ROUTES = {
    ("POST", "/api/v1/responses"), ("POST", "/api/v1/responses/{exchange_id}/feedback"),
    ("POST", "/v1/chat/completions"), ("POST", "/v1/responses"), ("GET", "/v1/models"),
    ("POST", "/api/v1/vapi/chat/completions"),
}


def depends_on(dependant, call) -> bool:
    return dependant.call is call or any(depends_on(item, call) for item in dependant.dependencies)


def takes_key(dependant) -> bool:
    return getattr(dependant.call, "__qualname__", "").startswith("key_for.") or any(map(takes_key, dependant.dependencies))


def api_routes(routes):
    """FastAPI may keep an included router whole, so look inside those too."""
    for route in routes:
        if isinstance(route, APIRoute):
            yield route
        elif inner := getattr(getattr(route, "original_router", None), "routes", None):
            yield from api_routes(inner)


class KeyCase(AssistantCase, AuthCase):
    def listed(self, org_id=None):
        response = self.client.get(f"{self.base_of(org_id or self.org_id)}/keys")
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def revoke(self, key, client=None):
        return (client or self.client).delete(f"{self.channel_url('api')}/keys/{key['id']}")


class ReachTests(KeyCase):
    def test_a_key_is_no_sign_in_on_any_route(self):
        self.go_live()
        key = self.create_key()["key"]
        stranger = self.browser()
        signed_in, keyed, other = set(), set(), set()
        for route in api_routes(self.client.app.routes):
            for method in route.methods - {"HEAD"}:
                name = (method, route.path)
                if takes_key(route.dependant):
                    keyed.add(name)
                    self.assertFalse(depends_on(route.dependant, current_user), f"{name} takes a key and a user")
                elif depends_on(route.dependant, current_user):
                    signed_in.add(name)
                    path = re.sub(r"\{[^}]+\}", "1", route.path.replace("{org_id}", self.org_id))
                    response = stranger.request(method, path, json={}, headers={"Authorization": f"Bearer {key}"})
                    self.assertEqual(response.status_code, 401, f"{name}: {response.text[:200]}")
                else:
                    other.add(name)
        self.assertEqual(keyed, KEYED_ROUTES)
        self.assertEqual(other, OPEN)
        self.assertGreater(len(signed_in), 80)

    def test_a_key_of_another_channel_kind_is_refused(self):
        self.go_live()
        key = self.create_key()["key"]
        with self.database() as db:
            db.execute("update channels set kind = 'web' where id = %s", (self.channel_id("api"),))
        self.assertEqual(self.respond(key).status_code, 403)
        refused = self.client.get("/v1/models", headers={"Authorization": f"Bearer {key}"})
        self.assertEqual((refused.status_code, refused.json()["error"]["message"]),
                         (403, "This key belongs to a different kind of channel."))

    def test_a_revoked_key_and_one_whose_channel_is_gone_are_refused(self):
        self.go_live()
        first, second = self.create_key("One"), self.create_key("Two")
        self.assertEqual(self.revoke(first).status_code, 204)
        self.assertEqual((self.respond(first["key"]).status_code, self.respond(second["key"]).status_code), (401, 200))
        self.assertEqual(self.client.delete(self.channel_url("api")).status_code, 204)
        self.assertEqual(self.respond(second["key"]).status_code, 401)
        self.assertEqual(self.listed(), [], "the record goes with the channel")


class ListTests(KeyCase):
    def test_every_key_is_listed_with_its_channel_and_creator_in_one_query(self):
        partner = self.client.post(f"{self.base}/channels", json={"kind": "api", "name": "Partner"}).json()
        main = self.create_key("Main")
        self.client.post(f"{self.base}/channels/{partner['id']}/keys", json={"name": "Partner key"})
        statements = []
        def track(_connection, _cursor, statement, *_):
            if "api_keys" in statement:
                statements.append(statement)
        event.listen(self.services.engine, "before_cursor_execute", track)
        self.addCleanup(event.remove, self.services.engine, "before_cursor_execute", track)
        items = self.listed()
        self.assertEqual([(item["name"], item["access"]["channel_name"]) for item in items],
                         [("Partner key", "Partner"), ("Main", "API")])
        self.assertEqual(items[1]["access"], {"kind": "channel", "channel_id": self.channel_id("api"), "channel_name": "API",
                                              "channel_kind": "api"})
        self.assertEqual((items[1]["created_by"], items[1]["last_used_at"], items[1]["revoked_at"]),
                         ({"email": OWNER_EMAIL, "member": True}, None, None))
        self.assertEqual(len([s for s in statements if "users" in s]), 1 + 1, "one for the page, one for the channel list")
        with self.database() as db:
            db.execute("insert into api_keys (id,org_id,channel_id,name,prefix,digest,created_at) select 'k' || n, %s, %s, "
                       "'Key ' || n, 'ab_', 'd' || n, 't' from generate_series(1, 50) n", (self.org_id, partner["id"]))
        statements.clear()
        self.assertEqual(len(self.listed()), 52)
        self.assertEqual(len(statements), 1, "the same single query for 52 keys")
        self.assertNotIn(main["key"], self.client.get(f"{self.base}/keys").text)

    def test_a_revoked_key_stays_as_a_record_that_can_never_work(self):
        ada = self.join("ada@example.com", "admin")
        self.go_live()
        key = self.create_key("Old")
        self.create_key("New")
        self.assertEqual(self.revoke(key, ada).status_code, 204)
        self.assertEqual(self.revoke(key).status_code, 404, "it is revoked once")
        new, old = self.listed()
        self.assertEqual((new["name"], new["revoked_at"], old["name"]), ("New", None, "Old"))
        self.assertEqual(old["revoked_by"], {"email": "ada@example.com", "member": True})
        self.assertGreater(old["revoked_at"], old["created_at"])
        self.assertEqual([item["name"] for item in self.keys()], ["New"], "the channel shows working keys only")
        with self.database() as db:
            digest = db.execute("select digest from api_keys where id = %s", (key["id"],)).fetchone()[0]
        self.assertEqual(digest, f"revoked:{key['id']}")

    def test_a_key_outlives_the_membership_of_its_creator(self):
        self.go_live()
        ada = self.join("ada@example.com", "admin")
        key = ada.post(f"{self.channel_url('api')}/keys", json={"name": "Hers"}).json()
        ada_id = ada.get("/api/v1/auth/me").json()["id"]
        self.assertEqual(self.client.delete(f"{self.base}/members/{ada_id}").status_code, 204)
        self.assertEqual(self.respond(key["key"]).status_code, 200)
        self.assertEqual(self.listed()[0]["created_by"], {"email": "ada@example.com", "member": False})

    def test_only_admins_of_the_organization_manage_keys(self):
        other = self.create_org("Globex")
        ada, max_ = self.join("ada@example.com", "admin"), self.join("max@example.com")
        mine, theirs = self.create_key("Mine"), self.create_key("Theirs", org_id=other)
        self.assertEqual([item["name"] for item in self.listed()], ["Mine"])
        self.assertEqual([item["name"] for item in self.listed(other)], ["Theirs"])
        self.assertEqual([ada.get(f"{self.base}/keys").status_code, max_.get(f"{self.base}/keys").status_code,
                          ada.get(f"{self.base_of(other)}/keys").status_code], [200, 403, 404])
        self.assertEqual(max_.delete(f"{self.channel_url('api')}/keys/{mine['id']}").status_code, 403)
        for channel in (self.channel_url("api"), self.channel_url("api", other)):
            self.assertEqual(ada.delete(f"{channel}/keys/{theirs['id']}").status_code, 404)
        self.assertEqual(ada.post(f"{self.base}/channels/{self.channel_id('api', other)}/keys", json={"name": "x"}).status_code, 404)
        self.assertEqual(self.listed(other)[0]["revoked_at"], None)


class UseTests(KeyCase):
    def test_use_is_recorded_at_most_every_five_minutes(self):
        self.go_live()
        key = self.create_key()
        writes = []
        def track(_connection, _cursor, statement, *_):
            if statement.startswith("UPDATE api_keys"):
                writes.append(statement)
        event.listen(self.services.engine, "before_cursor_execute", track)
        self.addCleanup(event.remove, self.services.engine, "before_cursor_execute", track)
        for _ in range(100):
            self.services.keys.authenticate(key["key"])
        self.assertEqual(len(writes), 1)
        first = self.listed()[0]["last_used_at"]
        self.assertLess(datetime.now(timezone.utc) - datetime.fromisoformat(first), timedelta(minutes=1))
        with self.database() as db:
            db.execute("update api_keys set last_used_at = %s", ((datetime.now(timezone.utc) - timedelta(minutes=6)).isoformat(),))
        self.services.keys.authenticate(key["key"])
        self.assertEqual((len(writes), self.listed()[0]["last_used_at"] > first), (2, True))

    def test_a_failed_record_of_use_does_not_refuse_the_request(self):
        self.go_live()
        key = self.create_key()["key"]
        failure = OperationalError("update", {"key": key}, Exception("down"))
        with patch.object(self.services.keys.keys, "touch", side_effect=failure), self.assertLogs("app", logging.WARNING) as logs:
            self.assertEqual(self.respond(key).status_code, 200)
        self.assertNotIn(key, "".join(logs.output))

    def test_history_names_the_key_that_asked(self):
        self.go_live()
        key = self.create_key("Website backend")
        self.assertEqual(self.respond(key["key"]).status_code, 200)
        saved = lambda: self.client.get(f"{self.base}/visitors").json()["items"][0]
        self.assertEqual(saved()["key_name"], "Website backend")
        self.revoke(key)
        self.assertEqual(saved()["key_name"], "Website backend", "the record outlives the key")
        with self.database() as db:
            self.assertEqual(db.execute("select key_id from visitor_exchanges").fetchall(), [(key["id"],)])
