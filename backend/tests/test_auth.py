import re
from dataclasses import replace

from fastapi.testclient import TestClient

from app.application import create_app
from app.core.security import digest_of, hash_password, verify_password
from app.dependencies import SESSION_COOKIE
from tests.support import OWNER_EMAIL, PASSWORD, AppTestCase, org_setup
from tests.version_names import named


class AuthCase(AppTestCase):
    def browser(self, settings=None, base_url="http://testserver"):
        """A new browser: its own cookies, the same installation."""
        client = TestClient(create_app(settings or self.settings), base_url=base_url)
        client.__enter__()
        self.addCleanup(client.__exit__, None, None, None)
        return client

    def join(self, email, role="member"):
        response = self.client.post(f"{self.base}/members", json={"email": email, "password": PASSWORD})
        self.assertEqual(response.status_code, 201, response.text)
        if role != "member":
            member_id = response.json()["user_id"]
            self.assertEqual(self.client.patch(f"{self.base}/members/{member_id}", json={"role": role}).status_code, 204)
        client = self.browser()
        self.assertEqual(client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD}).status_code, 200)
        return client


class AccountTests(AuthCase):
    def test_the_first_account_is_created_by_whoever_opens_a_new_installation_and_nobody_else_can(self):
        fresh = self.browser()
        self.assertEqual(fresh.get("/api/v1/auth/status").json(), {"setup_required": False, "user": None})
        closed = fresh.post("/api/v1/auth/register", json={"email": "eve@example.com", "name": "Eve", "password": PASSWORD, "organization": org_setup("Other")})
        self.assertEqual(closed.status_code, 403)

    def test_passwords_and_session_tokens_are_stored_only_as_digests(self):
        token = self.client.cookies.get(SESSION_COOKIE)
        with self.database() as db:
            users = db.execute("select password_hash from users").fetchall()
            sessions = [row[0] for row in db.execute("select digest from auth_sessions")]
        self.assertTrue(users[0][0].startswith("scrypt$") and PASSWORD not in users[0][0])
        self.assertEqual(sessions, [digest_of(token)])
        self.assertTrue(verify_password(PASSWORD, hash_password(PASSWORD)))
        self.assertFalse(verify_password("another password", hash_password(PASSWORD)))

    def test_the_session_cookie_cannot_be_read_by_scripts(self):
        response = self.browser().post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": PASSWORD})
        cookie = response.headers["set-cookie"].lower()
        self.assertIn("httponly", cookie)
        self.assertIn("samesite=lax", cookie)

    def test_login_validation_preserves_location_without_echoing_credentials(self):
        browser = self.browser()
        response = browser.post("/api/v1/auth/login", json={"email": {}, "password": "private-sentinel"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["detail"][0]["loc"], ["body", "email"])
        self.assertNotIn("private-sentinel", response.text)
        self.assertEqual(browser.get("/api/v1/auth/me").status_code, 401)

    def test_sign_in_and_out(self):
        client = self.browser()
        self.assertEqual(client.get("/api/v1/orgs").status_code, 401)
        self.assertEqual(client.post("/api/v1/auth/login", json={"email": "OLIVE@example.com ", "password": PASSWORD}).status_code, 200)
        self.assertEqual(client.get("/api/v1/auth/me").json()["email"], OWNER_EMAIL)
        self.assertEqual(client.post("/api/v1/auth/logout").status_code, 204)
        self.assertEqual(client.get("/api/v1/auth/me").status_code, 401)

    def test_a_wrong_password_and_an_unknown_email_look_the_same(self):
        client = self.browser()
        wrong = client.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": "not the password"})
        unknown = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": PASSWORD})
        self.assertEqual((wrong.status_code, unknown.status_code), (401, 401))
        self.assertEqual(wrong.json(), unknown.json())

    def test_every_attempt_is_in_the_audit_trail_without_secrets(self):
        client = self.browser()
        client.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": "not the password"})
        client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": PASSWORD})
        client.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": PASSWORD})
        outcomes = [item["outcome"] for item in client.get("/api/v1/auth/activity").json()]
        self.assertEqual(sorted(outcomes), ["bad_password", "signed_in", "signed_in"])
        with self.database() as db:
            everything = " ".join(str(value) for event in db.execute("select * from sign_in_events") for value in event)
        self.assertNotIn(PASSWORD, everything)
        self.assertNotIn("not the password", everything)
        self.assertIn("unknown_email", everything)

    def test_repeated_attempts_are_refused(self):
        limited = self.browser(replace(self.settings, login_rate_limit=3))
        attempt = lambda: limited.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": "x"}).status_code
        self.assertEqual([attempt() for _ in range(4)], [401, 401, 401, 429])
        self.assertEqual(limited.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": PASSWORD}).status_code, 429)
        self.assertIn("too_many_attempts", [item["outcome"] for item in self.client.get("/api/v1/auth/activity").json()])

    def test_changing_the_password_signs_out_the_other_browsers(self):
        other = self.browser()
        other.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": PASSWORD})
        body = {"current_password": "wrong password", "password": "a brand new password"}
        self.assertEqual(self.client.patch("/api/v1/auth/password", json=body).status_code, 403)
        body["current_password"] = PASSWORD
        self.assertEqual(self.client.patch("/api/v1/auth/password", json=body).status_code, 204)
        self.assertEqual(other.get("/api/v1/auth/me").status_code, 401)
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 200)
        self.assertEqual(self.browser().post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": PASSWORD}).status_code, 401)

    def test_short_passwords_and_bad_emails_are_refused(self):
        client = self.browser()
        self.assertEqual(client.post("/api/v1/auth/login", json={"email": "not an email", "password": "x"}).status_code, 422)
        short = {"email": "kim@example.com", "password": "secret123"}
        response = self.client.post(f"{self.base}/members", json=short)
        self.assertEqual(response.status_code, 422)
        self.assertNotIn(short["password"], response.text)

    def test_an_expired_session_is_signed_out(self):
        with self.database() as db:
            db.execute("update auth_sessions set expires_at = '2000-01-01T00:00:00+00:00'")
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)


class ProvisioningTests(AuthCase):
    def test_a_new_member_can_sign_in_with_the_provisioned_password(self):
        pat = self.join("pat@example.com")
        self.assertEqual([org["role"] for org in pat.get("/api/v1/orgs").json()], ["member"])
        members = {member["email"]: member for member in self.client.get(f"{self.base}/members").json()}
        self.assertTrue(members[OWNER_EMAIL]["is_founder"])
        self.assertFalse(members["pat@example.com"]["is_founder"])
        self.assertNotIn("password", str(members))

    def test_adding_an_existing_account_never_replaces_its_password(self):
        other = self.create_org("Globex")
        pat = self.join("pat@example.com")
        url = f"{self.base_of(other)}/members"
        self.assertEqual(self.client.post(url, json={"email": "pat@example.com", "password": "replacement password"}).status_code, 409)
        self.assertEqual(self.client.post(url, json={"email": "pat@example.com"}).status_code, 201)
        self.assertEqual(self.client.post(url, json={"email": "pat@example.com"}).status_code, 409)
        self.assertEqual(self.browser().post("/api/v1/auth/login", json={"email": "pat@example.com", "password": PASSWORD}).status_code, 200)
        self.assertEqual(sorted(org["name"] for org in pat.get("/api/v1/orgs").json()), ["Acme", "Globex"])

    def test_new_account_requires_a_password(self):
        self.assertEqual(self.client.post(f"{self.base}/members", json={"email": "new@example.com"}).status_code, 422)


class RoleTests(AuthCase):
    def setUp(self):
        super().setUp()
        self.admin = self.join("ada@example.com", "admin")
        self.member = self.join("max@example.com")

    def test_every_role_can_read_operational_activity_for_its_organization(self):
        for client in (self.client, self.admin, self.member):
            self.assertEqual(client.get(self.base + "/dashboard").status_code, 200)
        other = self.create_org("Owner only")
        for client in (self.member, self.admin):
            self.assertEqual(client.get(self.base_of(other) + "/dashboard").status_code, 404)
            self.assertEqual(client.get(self.base + "/dashboard").status_code, 200)

    def test_members_use_the_workspace_but_cannot_change_it(self):
        self.assertEqual(self.member.get(f"{self.base}/documents").status_code, 200)
        self.assertEqual(self.member.get(f"{self.base}/versions").status_code, 200)
        self.assertEqual(self.member.get(f"{self.base}/members").status_code, 200)
        forbidden = [
            self.member.patch(f"{self.base}/settings", json={}),
            self.member.post(f"{self.base}/versions", json=named()),
            self.member.delete(f"{self.base}/versions/1"),
            self.member.patch(f"{self.base}/versions/1", json={"name": "Mine"}),
            self.member.get(f"{self.base}/assistant"),
            self.member.patch(f"{self.base}/assistant", json={"top_k": 3}),
            self.member.post(f"{self.base}/channels/{self.channel_id('api')}/keys", json={"name": "Site"}),
            self.member.get(f"{self.base}/channels"),
            self.member.patch(f"{self.base}/channels/{self.channel_id('web')}", json={"enabled": False}),
            self.member.patch(f"{self.base}/evaluations/settings", json={"provider": "openrouter", "model": "acme/judge"}),
            self.member.patch(self.base, json={"name": "Mine now"}),
            self.member.post(f"{self.base}/members", json={"email": "x@example.com", "password": PASSWORD}),
        ]
        self.assertEqual([r.status_code for r in forbidden], [403] * len(forbidden))

    def test_admins_manage_the_assistant_and_people_but_not_owners(self):
        self.assertEqual(self.admin.post(f"{self.base}/channels/{self.channel_id('api')}/keys", json={"name": "Site"}).status_code, 201)
        self.assertEqual(self.admin.patch(self.base, json={"name": "Acme Inc"}).status_code, 200)
        self.assertEqual(self.admin.post(f"{self.base}/members", json={"email": "x@example.com", "password": PASSWORD}).status_code, 201)
        owner_id = self.client.get("/api/v1/auth/me").json()["id"]
        self.assertEqual(self.admin.patch(f"{self.base}/members/{owner_id}", json={"role": "member"}).status_code, 403)
        self.assertEqual(self.admin.delete(f"{self.base}/members/{owner_id}").status_code, 403)
        mine = self.admin.get("/api/v1/auth/me").json()["id"]
        self.assertEqual(self.admin.patch(f"{self.base}/members/{mine}", json={"role": "owner"}).status_code, 403)

    def test_an_owner_changes_roles_and_removes_people(self):
        max_id = self.member.get("/api/v1/auth/me").json()["id"]
        self.assertEqual(self.client.patch(f"{self.base}/members/{max_id}", json={"role": "admin"}).status_code, 204)
        self.assertEqual(self.member.get(f"{self.base}/assistant").status_code, 200)
        self.assertEqual(self.client.delete(f"{self.base}/members/{max_id}").status_code, 204)
        self.assertEqual(self.member.get(f"{self.base}/documents").status_code, 404)

    def test_a_member_can_leave_but_not_remove_others(self):
        ada_id = self.admin.get("/api/v1/auth/me").json()["id"]
        max_id = self.member.get("/api/v1/auth/me").json()["id"]
        self.assertEqual(self.member.delete(f"{self.base}/members/{ada_id}").status_code, 403)
        self.assertEqual(self.member.delete(f"{self.base}/members/{max_id}").status_code, 204)

    def test_a_founding_owner_cannot_leave_or_be_demoted_even_after_promoting_another_owner(self):
        owner_id = self.client.get("/api/v1/auth/me").json()["id"]
        self.assertEqual(self.client.patch(f"{self.base}/members/{owner_id}", json={"role": "admin"}).status_code, 409)
        self.assertEqual(self.client.delete(f"{self.base}/members/{owner_id}").status_code, 409)
        ada_id = self.admin.get("/api/v1/auth/me").json()["id"]
        self.assertEqual(self.client.patch(f"{self.base}/members/{ada_id}", json={"role": "owner"}).status_code, 204)
        self.assertEqual(self.client.patch(f"{self.base}/members/{owner_id}", json={"role": "admin"}).status_code, 409)


class MembershipIsolationTests(AuthCase):
    def test_nobody_sees_an_organization_they_do_not_belong_to(self):
        stranger = self.join("sam@example.com")  # joins Acme only
        theirs = stranger.post("/api/v1/orgs", json=org_setup("Sam's own")).json()
        self.assertEqual(theirs["role"], "owner")
        self.assertEqual(sorted(o["name"] for o in stranger.get("/api/v1/orgs").json()), ["Acme", "Sam's own"])
        outsider = self.browser()
        outsider.post("/api/v1/auth/login", json={"email": "sam@example.com", "password": PASSWORD})
        self.assertEqual([o["name"] for o in self.client.get("/api/v1/orgs").json()], ["Acme"])
        base = self.base_of(theirs["id"])
        for method, path in (("get", ""), ("get", "/documents"), ("get", "/versions"), ("get", "/assistant"), ("get", "/channels"),
                             ("get", "/members"), ("get", "/visitors"), ("get", "/evaluations/settings")):
            self.assertEqual(getattr(self.client, method)(base + path).status_code, 404, path)
        self.assertEqual(self.client.post(f"{base}/members", json={"email": "x@example.com", "password": PASSWORD}).status_code, 404)
        self.assertEqual(self.client.post(f"{base}/channels/api/keys", json={"name": "Site"}).status_code, 404)

    def test_every_workspace_route_needs_a_signed_in_member(self):
        anonymous = self.browser()
        spec = anonymous.get("/openapi.json").json()
        # The webhook of a channel is signed by the provider, not by a member.
        open_paths = ("/api/v1/auth/", "/api/v1/public/", "/api/v1/responses", "/api/v1/channels/")
        for path, methods in spec["paths"].items():
            if not path.startswith("/api/") or path.startswith(open_paths):
                continue
            for method in methods:
                url = path.replace("{org_id}", self.org_id)
                url = re.sub(r"\{[^}]+\}", "x", url)
                response = anonymous.request(method.upper(), url, json={})
                self.assertEqual(response.status_code, 401, (method, path))


class OriginTests(AuthCase):
    def test_a_published_instance_refuses_writes_from_other_websites(self):
        published = self.settings.__class__(**{**self.settings.__dict__, "public_url": "https://askbase.example.com"})
        client = self.browser(published, "https://askbase.example.com")
        client.post("/api/v1/auth/login", json={"email": OWNER_EMAIL, "password": PASSWORD}, headers={"Origin": "https://askbase.example.com"})
        evil = {"Origin": "https://evil.example.com"}
        self.assertEqual(client.post("/api/v1/orgs", json=org_setup("X"), headers=evil).status_code, 403)
        self.assertEqual(client.post("/api/v1/orgs", json=org_setup("X"), headers={"Origin": "https://askbase.example.com"}).status_code, 201)
        # Visitors write from any website by design.
        self.assertNotEqual(client.post("/api/v1/public/channels/x/chat", json={"question": "Hi"}, headers=evil).status_code, 403)
