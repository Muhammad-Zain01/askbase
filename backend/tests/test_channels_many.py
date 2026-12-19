"""An organization can have several channels of one kind. Each has its own name, version, instructions, switch and
credentials, and none can answer, read or remove another's."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

from channel_fixture import inbound
from support import chat_result
from test_assistant import UNAVAILABLE, AssistantCase
from test_channels import DeliveryCase
from tests.version_names import named

OWNER_LINE = "Always mention the owner's policy."
CHANNEL_LINE = "Answer in the voice of this channel."


ORIGINAL = {"web": "Web chat", "api": "API"}


class ManyChannelCase(AssistantCase):
    def channel_id(self, kind, org_id=None):
        """The channel the organization started with, however many more of its kind sort before it by name."""
        return next(item["id"] for item in self.listed(org_id) if (item["kind"], item["name"]) == (kind, ORIGINAL[kind]))

    def add(self, kind, name, org_id=None):
        response = self.client.post(f"{self.base_of(org_id or self.org_id)}/channels", json={"kind": kind, "name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def turn_on(self, channel, org_id=None):
        response = self.client.patch(f"{self.base_of(org_id or self.org_id)}/channels/{channel['id']}", json={"enabled": True})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def pin(self, channel, version, org_id=None):
        response = self.client.put(f"{self.base_of(org_id or self.org_id)}/channels/{channel['id']}/version",
                                   json={"version": version})
        self.assertEqual(response.status_code, 200, response.text)

    def publish_second(self, org_id=None):
        self.upload("second.md", b"Refunds take 5 days.", org_id=org_id or self.org_id)
        response = self.client.post(f"{self.base_of(org_id or self.org_id)}/versions", json=named())
        self.assertEqual(response.status_code, 201, response.text)

    def chat(self, channel, question="How long?"):
        return self.client.post(f"/api/v1/public/channels/{channel['id']}/chat", json={"question": question})

    def listed(self, org_id=None):
        return self.client.get(f"{self.base_of(org_id or self.org_id)}/channels").json()

    def system(self):
        return self.provider.requests[-1][1]["messages"][0]["content"]


class NamesTests(ManyChannelCase):
    def test_several_channels_of_one_kind_have_their_own_ids_and_unique_names(self):
        docs, shop = self.add("web", "Docs"), self.add("web", "Shop")
        self.assertEqual(len({docs["id"], shop["id"], self.channel_id("web")}), 3)
        self.assertEqual([(item["kind"], item["name"]) for item in self.listed()],
                         [("web", "Docs"), ("web", "Shop"), ("web", "Web chat"), ("api", "API")],
                         "by kind, then name")
        self.assertEqual(self.client.post(f"{self.base}/channels", json={"kind": "web", "name": "Docs"}).status_code, 409)
        self.assertEqual(self.client.patch(f"{self.base}/channels/{shop['id']}", json={"name": "Docs"}).status_code, 409)
        renamed = self.client.patch(f"{self.base}/channels/{shop['id']}", json={"name": "  Store  "})
        self.assertEqual((renamed.status_code, renamed.json()["name"]), (200, "Store"))
        self.assertEqual(self.client.patch(f"{self.base}/channels/{shop['id']}", json={"name": "Store"}).status_code, 200,
                         "keeping a channel's own name is not a clash")

    def test_names_and_instructions_are_trimmed_and_capped(self):
        web = self.channel_id("web")
        for body in ({"name": ""}, {"name": "   "}, {"name": "x" * 81}, {"name": None}, {"instructions": "x" * 2001},
                     {"instructions": None}):
            with self.subTest(body=body):
                self.assertEqual(self.client.patch(f"{self.base}/channels/{web}", json=body).status_code, 422)
        for kind, name in (("web", ""), ("web", "x" * 81), ("api", "  ")):
            self.assertEqual(self.client.post(f"{self.base}/channels", json={"kind": kind, "name": name}).status_code, 422)
        saved = self.client.patch(f"{self.base}/channels/{web}", json={"instructions": " " + "x" * 1998 + " "})
        self.assertEqual((saved.status_code, len(saved.json()["instructions"])), (200, 1998))
        self.assertEqual(self.client.patch(f"{self.base}/channels/{web}", json={"instructions": ""}).json()["instructions"], "")

    def test_one_organizations_ids_and_names_never_reach_another(self):
        other = self.create_org("Globex")
        mine = self.add("web", "Shared name")
        theirs = self.add("web", "Shared name", other)
        self.assertNotEqual(mine["id"], theirs["id"])
        self.assertEqual([item["id"] for item in self.listed(other) if item["name"] == "Shared name"], [theirs["id"]])
        self.go_live()  # With a published version, turning a channel on is a valid request: only the id is wrong.
        for method, path, body in (("PATCH", "", {"enabled": True}), ("DELETE", "", None), ("PUT", "/version", {"version": 1}),
                                   ("POST", "/test", None), ("POST", "/keys", {"name": "x"})):
            with self.subTest(method=method, path=path):
                response = self.client.request(method, f"{self.base}/channels/{theirs['id']}{path}", json=body)
                self.assertEqual(response.status_code, 404)
        self.go_live(other)
        self.assertEqual(self.client.get(f"/api/v1/public/channels/{theirs['id']}").status_code, 404,
                         "the refused requests left it off")
        self.turn_on(theirs, other)
        self.assertEqual(self.client.get(f"/api/v1/public/channels/{theirs['id']}").status_code, 200,
                         "its own address, on its own switch")
        self.assertEqual(self.client.delete(f"{self.base_of(other)}/channels/{mine['id']}").status_code, 404)
        self.assertEqual(self.client.get(f"{self.base_of(other)}/visitors", params={"channel_id": mine["id"]}).json()["total"], 0)
        self.assertEqual([item["id"] for item in self.listed(other) if item["name"] == "Shared name"], [theirs["id"]])


class WebChatTests(ManyChannelCase):
    def test_two_web_chats_pinned_to_different_versions_answer_from_their_own(self):
        self.go_live()
        self.publish_second()
        docs = self.add("web", "Docs")
        self.turn_on(docs)
        first = next(item for item in self.listed() if item["name"] == "Web chat")
        self.pin(first, 1)
        self.pin(docs, 2)
        self.assertEqual((chat_result(self.chat(first))["version"], chat_result(self.chat(docs))["version"]), (1, 2))
        self.pin(first, None)
        self.assertEqual(chat_result(self.chat(first))["version"], 2, "unpinned follows the latest")
        self.assertEqual(chat_result(self.chat(docs))["version"], 2)
        history = self.client.get(f"{self.base}/visitors").json()["items"]
        self.assertEqual({(item["channel_name"], item["version"]) for item in history},
                         {("Web chat", 1), ("Docs", 2), ("Web chat", 2)})
        only_docs = self.client.get(f"{self.base}/visitors/conversations", params={"channel_id": docs["id"]}).json()
        self.assertEqual({item["channel_id"] for item in only_docs["items"]}, {docs["id"]})
        self.assertEqual(only_docs["total"], 2)

    def test_each_web_chat_has_its_own_switch_and_a_removed_one_closes_its_address(self):
        self.go_live()
        docs = self.add("web", "Docs")
        self.assertEqual(self.chat(docs).status_code, 404, "added off")
        self.turn_on(docs)
        self.assertEqual(chat_result(self.chat(docs))["status"], "answered")
        self.client.patch(f"{self.base}/channels/{docs['id']}", json={"enabled": False})
        response = self.chat(docs)
        self.assertEqual((response.status_code, response.json()["detail"]), (404, UNAVAILABLE))
        self.assertEqual(self.client.get(self.public()).status_code, 200, "the other Web chat is untouched")
        self.turn_on(docs)
        self.assertEqual(self.chat(docs).status_code, 200)
        self.assertEqual(self.client.delete(f"{self.base}/channels/{docs['id']}").status_code, 204)
        self.assertEqual(self.chat(docs).status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/public/channels/{docs['id']}").status_code, 404)
        self.assertEqual(self.client.get(self.public()).status_code, 200)

    def test_a_visitor_can_rate_and_present_only_through_the_channel_that_answered(self):
        self.go_live()
        docs = self.add("web", "Docs")
        self.turn_on(docs)
        answered = chat_result(self.chat(docs))
        other, own = self.public(), f"/api/v1/public/channels/{docs['id']}"
        self.assertNotEqual(other, own)
        self.assertEqual(self.client.get(other).status_code, 200, "the other Web chat is on: only the answer is not its")
        for path, body in (("feedback", {"value": "down"}), ("presence", {"opened": True, "revision": 1})):
            wrong = self.client.post(f"{other}/answers/{answered['id']}/{path}", json=body)
            self.assertEqual(wrong.status_code, 404, path)
            right = self.client.post(f"{own}/answers/{answered['id']}/{path}", json=body)
            self.assertEqual(right.status_code, 204, path)

    def test_follow_up_cannot_carry_another_channels_context_and_off_channels_cannot_go_live(self):
        self.go_live()
        docs = self.turn_on(self.add("web", "Docs"))
        first = chat_result(self.chat(docs))
        identifier = first["id"]
        active = {item["id"]: item["last_activity_at"] for item in self.listed()}
        self.assertIsNotNone(active[docs["id"]])
        self.assertIsNone(active[self.channel_id("web")])
        reply = self.client.post(self.public() + "/chat", json={
            "question": "What is the policy?", "previous_exchange_id": identifier})
        second = chat_result(reply)
        rows = self.client.get(self.base + "/visitors").json()["items"]
        self.assertEqual({item["conversation_id"] for item in rows}, {identifier, second["id"]})
        self.client.patch(f"{self.base}/channels/{docs['id']}", json={"enabled": False})
        url = f"/api/v1/public/channels/{docs['id']}/answers/{identifier}/presence"
        self.assertEqual(self.client.post(url, json={"opened": True, "revision": 1}).status_code, 404)
        self.assertEqual(self.client.post(url, json={"opened": False, "revision": 2}).status_code, 204)

    def test_removed_channels_conversations_stay_with_their_kind(self):
        self.go_live()
        docs = self.add("web", "Docs")
        self.turn_on(docs)
        self.chat(docs)
        self.client.delete(f"{self.base}/channels/{docs['id']}")
        item, = self.client.get(f"{self.base}/visitors").json()["items"]
        self.assertEqual((item["channel_kind"], item["channel_id"], item["channel_name"]), ("web", None, None))
        conversation, = self.client.get(f"{self.base}/visitors/conversations").json()["items"]
        self.assertEqual((conversation["channel_kind"], conversation["channel_id"], conversation["channel_name"]),
                         ("web", None, None))
        self.assertEqual(self.client.get(f"{self.base}/visitors/conversations/{conversation['id']}").status_code, 200)
        self.assertEqual(self.client.get(f"{self.base}/visitors/conversations", params={"channel_id": docs["id"]}).json()["total"], 0)

    def test_the_dashboard_lists_each_enabled_channel_with_its_version_from_one_listing(self):
        self.go_live()
        self.publish_second()
        docs = self.add("web", "Docs")
        self.turn_on(docs)
        self.pin(docs, 1)
        calls = []
        real = self.services.channels.serving
        with patch.object(self.services.channels, "serving", lambda *args: calls.append(args) or real(*args)), \
                patch.object(self.services.channels, "list", side_effect=AssertionError("the Dashboard needs no keys")):
            dashboard = self.client.get(f"{self.base}/dashboard?days=7").json()
            self.assertTrue(dashboard["published"])
            serving = dashboard["serving"]
        self.assertEqual(len(calls), 1)
        self.assertEqual([(item["name"], item["kind"], item["version"], item["pinned"]) for item in serving],
                         [("Docs", "web", 1, True), ("Web chat", "web", 2, False), ("API", "api", 2, False)])
        self.client.patch(f"{self.base}/channels/{docs['id']}", json={"enabled": False})
        names = [item["name"] for item in self.client.get(f"{self.base}/dashboard?days=7").json()["serving"]]
        self.assertEqual(names, ["Web chat", "API"], "a channel that is off serves nothing")

    def test_channel_instructions_follow_the_versions_and_only_on_their_own_channel(self):
        self.client.patch(self.assistant_url, json={"instructions": OWNER_LINE}).raise_for_status()
        self.go_live()
        docs = self.add("web", "Docs")
        self.turn_on(docs)
        self.client.patch(f"{self.base}/channels/{docs['id']}", json={"instructions": CHANNEL_LINE}).raise_for_status()
        self.chat(docs)
        prompt = self.system()
        self.assertIn(OWNER_LINE, prompt)
        self.assertIn(CHANNEL_LINE, prompt)
        self.assertLess(prompt.index(OWNER_LINE), prompt.index(CHANNEL_LINE), "the channel's text comes after the version's")
        self.client.post(f"{self.public()}/chat", json={"question": "How long?"})
        self.assertIn(OWNER_LINE, self.system())
        self.assertNotIn(CHANNEL_LINE, self.system(), "another Web chat is not affected")
        key = self.create_key()["key"]
        self.assertEqual(self.respond(key).status_code, 200)
        self.assertNotIn(CHANNEL_LINE, self.system())
        self.client.patch(f"{self.base}/channels/{docs['id']}", json={"instructions": ""}).raise_for_status()
        self.chat(docs)
        self.assertNotIn(CHANNEL_LINE, self.system())


class KeyTests(ManyChannelCase):
    def test_api_branches_stay_on_one_channel_across_pin_changes_and_removal(self):
        self.go_live()
        partner = self.turn_on(self.add("api", "Partner"))
        main_key = self.create_key()["key"]
        partner_key = self.client.post(f"{self.base}/channels/{partner['id']}/keys", json={"name": "Partner"}).json()["key"]
        self.pin(partner, 1)
        parent = self.respond(partner_key).json()
        self.publish_second()
        self.pin(partner, None)

        def follow(key, previous):
            response = self.client.post("/api/v1/responses", headers={"Authorization": f"Bearer {key}"},
                                        json={"question": "How long?", "previous_exchange_id": previous})
            self.assertEqual(response.status_code, 200)
            answer = response.json()
            with self.database() as db:
                row = db.execute("select conversation_id, previous_exchange_id from visitor_exchanges "
                                 "where org_id = %s and id = %s", (self.org_id, answer["id"])).fetchone()
            return answer, row

        continued, branch = follow(partner_key, parent["id"])
        self.assertEqual((parent["version"], continued["version"]), (1, 2))
        self.assertEqual(branch, (parent["id"], parent["id"]))
        web = chat_result(self.chat({"id": self.channel_id("web")}))
        for previous in (web["id"], parent["id"]):
            answer, row = follow(main_key, previous)
            self.assertEqual(row, (answer["id"], None))
        self.assertEqual(self.client.delete(f"{self.base}/channels/{partner['id']}").status_code, 204)
        answer, row = follow(main_key, continued["id"])
        self.assertEqual(row, (answer["id"], None))

    def test_a_key_answers_only_through_its_own_api_channel(self):
        self.go_live()
        self.publish_second()
        partner = self.add("api", "Partner")
        self.turn_on(partner)
        main = next(item for item in self.listed() if item["kind"] == "api" and item["name"] == "API")
        self.pin(main, 1)
        self.pin(partner, 2)
        mine = self.create_key("Main")
        theirs = self.client.post(f"{self.base}/channels/{partner['id']}/keys", json={"name": "Partner key"}).json()
        self.assertEqual((self.respond(mine["key"]).json()["version"], self.respond(theirs["key"]).json()["version"]), (1, 2))
        self.assertEqual([k["id"] for k in next(i for i in self.listed() if i["id"] == main["id"])["keys"]], [mine["id"]])
        self.assertEqual([k["id"] for k in next(i for i in self.listed() if i["id"] == partner["id"])["keys"]], [theirs["id"]])
        wrong = self.client.delete(f"{self.base}/channels/{main['id']}/keys/{theirs['id']}")
        self.assertEqual(wrong.status_code, 404, "a key is deleted only through its own channel")
        self.assertEqual(self.respond(theirs["key"]).status_code, 200)
        self.client.patch(f"{self.base}/channels/{partner['id']}", json={"enabled": False})
        off = self.respond(theirs["key"])
        self.assertEqual((off.status_code, off.json()["detail"]), (404, UNAVAILABLE), "the key follows its own channel's switch")
        self.assertEqual(self.respond(mine["key"]).status_code, 200)

    def test_only_an_api_channel_has_keys_and_removing_one_deletes_only_its_keys(self):
        self.go_live()
        partner = self.add("api", "Partner")
        self.turn_on(partner)
        web = self.channel_id("web")
        self.assertEqual(self.client.post(f"{self.base}/channels/{web}/keys", json={"name": "x"}).status_code, 404)
        mine = self.create_key("Main")
        theirs = self.client.post(f"{self.base}/channels/{partner['id']}/keys", json={"name": "Partner key"}).json()
        self.assertEqual(self.client.delete(f"{self.base}/channels/{partner['id']}").status_code, 204)
        self.assertEqual(self.respond(theirs["key"]).status_code, 401, "its keys went with it")
        self.assertEqual(self.respond(mine["key"]).status_code, 200)
        with self.database() as db:
            self.assertEqual(db.execute("select count(*) from api_keys where org_id = %s", (self.org_id,)).fetchone()[0], 1)

    def test_two_organizations_keep_their_keys_apart(self):
        other = self.create_org("Globex")
        self.go_live()
        self.go_live(other)
        mine = self.create_key("Main")
        theirs = self.create_key("Theirs", org_id=other)
        extra = self.add("api", "Extra", other)
        self.assertEqual(self.client.post(f"{self.base}/channels/{extra['id']}/keys", json={"name": "x"}).status_code, 404,
                         "another organization's channel is never found")
        self.assertEqual(self.client.delete(f"{self.channel_url('api', other)}/keys/{theirs['id']}").status_code, 204)
        self.assertEqual(self.respond(theirs["key"]).status_code, 401)
        self.assertEqual(self.respond(mine["key"]).status_code, 200)


class TwoSlackTests(DeliveryCase):
    def setUp(self):
        super().setUp()
        self.second = self.add_slack(name="Support", allowed=("U2",), secret={"token": "xoxb-second"})
        self.first = self.slacks[self.org_id]

    def test_two_slack_channels_filter_limit_and_answer_independently(self):
        self.assertIsNone(self.receive(inbound("E1", sender="U2"), channel_id=self.first), "U2 is not allowed on the first")
        self.assertIsNone(self.receive(inbound("E1", sender="U1"), channel_id=self.second), "U1 is not allowed on the second")
        one = self.receive(inbound("E1", sender="U1"), channel_id=self.first)
        two = self.receive(inbound("E1", sender="U2"), channel_id=self.second)
        self.assertEqual(self.count("channel_deliveries"), 2, "the same event id on two channels is two deliveries")
        for delivery_id in (one, two):
            self.run_delivery(delivery_id)
        self.assertEqual([credentials for credentials, *_ in sorted(self.fake.sent, key=lambda sent: sent[0].get("token", ""))],
                         [{}, {"token": "xoxb-second"}], "each reply goes out with its own channel's credentials")
        exchanges = self.query("select channel_id, sender from visitor_exchanges order by sender")
        self.assertEqual(exchanges, [(self.first, "U1"), (self.second, "U2")])
        listed = self.client.get(f"{self.base}/visitors").json()["items"]
        self.assertEqual({(item["channel_name"], item["channel_kind"]) for item in listed}, {("Slack", "slack"), ("Support", "slack")})
        only = self.client.get(f"{self.base}/visitors/conversations", params={"channel_id": self.second}).json()
        self.assertEqual([item["channel_name"] for item in only["items"]], ["Support"])

    def test_turning_one_slack_channel_off_leaves_the_other_answering(self):
        self.query("update channels set enabled = false where id = %s", self.first)
        self.assertIsNone(self.receive(inbound("E1", sender="U1"), channel_id=self.first))
        self.assertIsNotNone(self.receive(inbound("E1", sender="U2"), channel_id=self.second))

    def test_each_channel_has_its_own_sender_limit(self):
        self.services.channels.sender_limit.limit = 1
        self.query("update channels set config = '{\"allowed_users\": [\"U1\"]}'::json where id = %s", self.second)
        self.assertIsNotNone(self.receive(inbound("E1"), channel_id=self.first))
        self.assertIsNone(self.receive(inbound("E2"), channel_id=self.first), "over the limit on this channel")
        self.assertIsNotNone(self.receive(inbound("E3"), channel_id=self.second), "the same sender, another channel")

    def test_channel_instructions_reach_only_their_channels_answers(self):
        self.query("update channels set instructions = %s where id = %s", CHANNEL_LINE, self.first)
        self.deliver(inbound("E1", sender="U1"), channel_id=self.first)
        self.assertIn(CHANNEL_LINE, self.provider.requests[-1][1]["messages"][0]["content"])
        self.deliver(inbound("E1", sender="U2"), channel_id=self.second)
        self.assertNotIn(CHANNEL_LINE, self.provider.requests[-1][1]["messages"][0]["content"])
        self.client.post(f"{self.public()}/chat", json={"question": "How long?"})
        self.assertNotIn(CHANNEL_LINE, self.provider.requests[-1][1]["messages"][0]["content"])

    def test_a_removed_channels_queued_delivery_is_never_answered_or_sent(self):
        delivery_id = self.receive(inbound("E1"), channel_id=self.first)
        self.assertEqual(self.client.delete(f"{self.base}/channels/{self.first}").status_code, 204)
        self.assertEqual(self.query("select count(*) from channel_deliveries where id = %s", delivery_id)[0][0], 0)
        self.run_delivery(delivery_id)
        self.assertEqual((self.fake.attempts, self.model_calls(), self.count("visitor_exchanges")), (0, [], 0))
        self.assertEqual(self.deliveries.repository.queued_ids(self.org_id), [])
        self.assertIsNotNone(self.receive(inbound("E1", sender="U2"), channel_id=self.second), "the other channel is unaffected")

    def race(self, meet_before_answer: bool):
        """A worker answering a claimed delivery while an admin removes the channel, forced to overlap by a barrier."""
        delivery_id = self.receive(inbound("E1"), channel_id=self.first)
        barrier = Barrier(2)
        real = self.services.visitors.answer

        def answer(*args, **kwargs):
            if meet_before_answer:
                barrier.wait(10)
                barrier.wait(10)
            result = real(*args, **kwargs)
            if not meet_before_answer:
                barrier.wait(10)
                barrier.wait(10)
            return result

        def remove():
            barrier.wait(10)
            self.services.channels.remove(self.org_id, self.first)
            barrier.wait(10)

        with patch.object(self.services.visitors, "answer", answer), ThreadPoolExecutor(2) as pool:
            removing = pool.submit(remove)
            self.run_delivery(delivery_id)
            removing.result(15)
        return delivery_id

    def test_a_channel_removed_after_the_claim_and_before_the_answer_sends_nothing(self):
        delivery_id = self.race(meet_before_answer=True)
        self.assertEqual((self.fake.attempts, self.fake.sent), (0, []))
        self.assertEqual(self.query("select count(*) from channel_deliveries where id = %s", delivery_id)[0][0], 0)
        self.assertEqual(self.query("select count(*) from channels where id = %s", self.first)[0][0], 0)

    def test_a_channel_removed_after_the_answer_and_before_the_send_sends_nothing(self):
        delivery_id = self.race(meet_before_answer=False)
        self.assertEqual((self.fake.attempts, self.fake.sent), (0, []))
        self.assertEqual(self.query("select count(*) from channel_deliveries where id = %s", delivery_id)[0][0], 0)
        self.assertEqual(self.query("select count(*) from channels where id = %s", self.first)[0][0], 0)

    def test_a_channel_switched_off_while_answering_is_failed_quietly_and_not_sent(self):
        delivery_id = self.receive(inbound("E1"), channel_id=self.first)
        real = self.services.visitors.answer

        def answer(*args, **kwargs):
            result = real(*args, **kwargs)
            self.query("update channels set enabled = false where id = %s", self.first)
            return result

        with patch.object(self.services.visitors, "answer", answer):
            self.run_delivery(delivery_id)
        self.assertEqual(self.fake.attempts, 0)
        self.assertEqual(self.delivery(delivery_id)[:2], ("failed", "This channel is not available."))
