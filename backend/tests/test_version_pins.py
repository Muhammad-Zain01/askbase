"""Channel version pins: which version each door serves, and what may not happen to a version that is in use."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from sqlalchemy import event

from support import chat_frames, chat_result
from test_assistant import AssistantCase
from tests.version_names import named

EXCHANGES = b"Exchanges are accepted within seven days."


class PinCase(AssistantCase):
    def publish(self, org_id=None):
        response = self.client.post(f"{self.base_of(org_id or self.org_id)}/versions", json=named())
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["number"]

    def pin(self, kind, version, org_id=None):
        return self.client.put(f"{self.channel_url(kind, org_id)}/version", json={"version": version})

    def channel(self, kind, org_id=None):
        channels = self.client.get(f"{self.base_of(org_id or self.org_id)}/channels").json()
        return next(item for item in channels if item["kind"] == kind)

    def web(self, org_id=None, question="How long?"):
        return self.client.post(f"{self.public(org_id)}/chat", json={"question": question})

    def exchange_versions(self):
        with self.database() as db:
            return [row[0] for row in db.execute(
                "select version from visitor_exchanges where org_id = %s order by created_at", (self.org_id,))]

    def pause_before(self, owner, name):
        """Holds the next call of `owner.name` until released, so a test can act while a turn is in flight."""
        entered, resume = Event(), Event()
        original = getattr(owner, name)

        def paused(*args, **kwargs):
            entered.set()
            assert resume.wait(10)
            return original(*args, **kwargs)

        return entered, resume, paused


class PinTests(PinCase):
    def test_channels_following_latest_move_on_publication_and_a_pinned_channel_stays(self):
        self.go_live()
        self.assertEqual((self.channel("web")["version"], self.channel("web")["version_pin"]), (1, None))
        self.assertEqual(chat_result(self.web())["version"], 1)
        self.publish()
        key = self.create_key()["key"]
        self.assertEqual(self.pin("api", 1).json()["version_pin"], 1)
        self.upload("exchanges.md", EXCHANGES)
        self.publish()
        self.assertEqual(chat_result(self.web())["version"], 3)
        self.assertEqual(self.respond(key).json()["version"], 1)
        self.assertEqual(self.exchange_versions(), [1, 3, 1])
        self.assertEqual((self.channel("api")["version"], self.channel("web")["version"]), (1, 3))
        follows = self.pin("api", None).json()
        self.assertEqual((follows["version_pin"], follows["version"]), (None, 3))
        self.assertEqual(self.respond(key).json()["version"], 3)

    def test_a_pin_must_be_a_version_of_this_organization_and_nothing_is_written_otherwise(self):
        other = self.create_org("Globex")
        self.go_live()
        self.go_live(other)
        self.publish(other)
        self.assertEqual(self.pin("web", 2).status_code, 404, "version 2 belongs to the other organization")
        for body in ({}, {"version": 0}, {"version": "x"}, {"version": 1, "extra": 1}):
            with self.subTest(body=body):
                self.assertEqual(self.client.put(f"{self.channel_url('web')}/version", json=body).status_code, 422)
        self.assertEqual(self.pin("slack", 1).status_code, 404, "Slack has no row until it is connected")
        self.assertEqual(self.pin("nothing", 1).status_code, 404)
        self.assertEqual(self.pin("web", 1, org_id="nobody").status_code, 404)
        self.assertEqual((self.channel("web")["version_pin"], self.channel("web", other)["version_pin"]), (None, None))
        self.assertEqual(self.pin("web", 2, other).status_code, 200)
        self.assertEqual((self.channel("web")["version_pin"], self.channel("web", other)["version_pin"]), (None, 2))

    def test_organizations_with_different_pins_never_cross(self):
        other = self.create_org("Globex")
        self.go_live()
        self.go_live(other)
        for org in (self.org_id, other):
            self.publish(org)
        self.pin("web", 1)
        self.pin("web", 2, other)
        self.assertEqual((chat_result(self.web())["version"], chat_result(self.web(other))["version"]), (1, 2))
        dashboards = [self.client.get(f"{self.base_of(org)}/dashboard").json() for org in (self.org_id, other)]
        serving = lambda dashboard: [(item["kind"], item["version"], item["pinned"]) for item in dashboard["serving"]]
        self.assertEqual([serving(d) for d in dashboards], [[("web", 1, True), ("api", 2, False)],
                                                              [("web", 2, True), ("api", 2, False)]],
                         "an unpinned channel follows the latest, a pinned one stays")
        self.pin("web", None)
        dashboard = self.client.get(f"{self.base}/dashboard").json()
        self.assertEqual(serving(dashboard), [("web", 2, False), ("api", 2, False)])
        channels = self.services.channels
        self.assertEqual((channels.served_numbers(self.org_id), channels.served_numbers(other)), ({2}, {2}))
        with self.database() as db:
            exchanges = db.execute("select org_id, version from visitor_exchanges order by created_at").fetchall()
        self.assertEqual(exchanges, [(self.org_id, 1), (other, 2)])

    def test_delete_and_prune_refuse_versions_a_channel_serves(self):
        self.go_live()
        for _ in range(2):
            self.publish()
        self.pin("api", 1)
        url = f"{self.base}/versions"
        for number in (1, 3):
            refused = self.client.delete(f"{url}/{number}")
            self.assertEqual((refused.status_code, refused.json()["detail"]),
                             (409, "A channel serves this version. Change the channel's version first."))
        in_use = {item["number"]: item["in_use"] for item in self.client.get(url).json()}
        self.assertEqual(in_use, {3: True, 2: False, 1: True})
        self.services.versions.retention = 1
        self.services.versions.prune(self.org_id)
        self.assertEqual([item["number"] for item in self.client.get(url).json()], [3, 1])
        self.pin("api", None)
        self.assertEqual(self.client.delete(f"{url}/1").status_code, 204)
        self.assertEqual(self.client.delete(f"{url}/3").status_code, 409, "the last version stays")

    def test_latest_is_accepted_and_live_is_refused(self):
        self.go_live()
        for target, status in (("latest", 200), ("draft", 200), ("v1", 200), ("live", 422)):
            with self.subTest(target=target):
                response = self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": target})
                self.assertEqual(response.status_code, status, response.text)

    def test_channel_list_queries_do_not_grow_with_versions(self):
        self.go_live()
        statements = []

        def observe(*args):
            statements.append(args[2])

        event.listen(self.services.engine, "before_cursor_execute", observe)
        self.addCleanup(event.remove, self.services.engine, "before_cursor_execute", observe)

        def measure():
            statements.clear()
            self.assertEqual(self.client.get(f"{self.base}/channels").status_code, 200)
            channels = len(statements)
            statements.clear()
            self.assertEqual(self.client.get(f"{self.base}/versions").status_code, 200)
            return channels, len(statements)

        one = measure()
        with self.database() as db:
            for number in range(2, 21):
                db.execute("insert into versions (id, name, number, snapshot, settings, tools, point_count, created_at, org_id) "
                           "select %s, %s, %s, 1, settings, tools, 1, 't', org_id from versions where org_id = %s and number = 1",
                           (f"r{number}", f"Filler {number}", number, self.org_id))
        self.assertEqual(measure(), one)
        self.assertEqual(self.channel("web")["version"], 20)


class PinRaceTests(PinCase):
    def test_a_turn_finishes_on_its_version_when_a_newer_one_is_published_mid_turn(self):
        self.go_live()
        self.upload("exchanges.md", EXCHANGES)
        entered, resume, paused = self.pause_before(self.services.agent.retrieval.models, "embed")
        with patch_embed(self, paused), ThreadPoolExecutor(2) as pool:
            turn = pool.submit(self.web)
            self.assertTrue(entered.wait(5))
            self.assertEqual(self.publish(), 2)
            resume.set()
            response = turn.result(15)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(chat_result(response)["version"], 1)
        self.assertEqual(self.exchange_versions(), [1])
        self.assertEqual(chat_result(self.web())["version"], 2)

    def test_a_pin_change_mid_turn_does_not_fail_the_turn(self):
        self.go_live()
        self.publish()
        entered, resume, paused = self.pause_before(self.services.agent.retrieval.models, "embed")
        with patch_embed(self, paused), ThreadPoolExecutor(2) as pool:
            turn = pool.submit(self.web)
            self.assertTrue(entered.wait(5))
            self.assertEqual(self.pin("web", 1).status_code, 200)
            resume.set()
            response = turn.result(15)
        self.assertEqual(chat_result(response)["version"], 2)
        self.assertEqual(self.exchange_versions(), [2])
        self.assertEqual(chat_result(self.web())["version"], 1)

    def test_a_delete_waits_for_a_read_in_progress_and_the_read_completes_on_its_version(self):
        self.go_live()
        self.publish()
        self.pin("web", 1)
        vectors = self.services.vectors
        entered, resume, paused = self.pause_before(vectors, "search")
        with patch_search(vectors, paused), ThreadPoolExecutor(2) as pool:
            turn = pool.submit(self.web)
            self.assertTrue(entered.wait(5), "the read holds the version lock")
            self.assertEqual(self.pin("web", None).status_code, 200, "version 1 is no longer served")
            removal = pool.submit(self.client.delete, f"{self.base}/versions/1")
            self.assertRaises(TimeoutError, removal.result, 0.7)
            self.assertTrue(vectors.snapshot_exists(self.org_id, 1))
            resume.set()
            response, removed = turn.result(15), removal.result(15)
        self.assertEqual(chat_result(response)["version"], 1)
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(vectors.snapshot_exists(self.org_id, 1))

    def test_a_read_that_starts_after_its_version_was_deleted_is_refused_not_answered_empty(self):
        self.go_live()
        self.publish()
        self.pin("web", 1)
        entered, resume, paused = self.pause_before(self.services.agent.retrieval.models, "embed")
        with patch_embed(self, paused), ThreadPoolExecutor(2) as pool:
            turn = pool.submit(self.web)
            self.assertTrue(entered.wait(5))
            self.pin("web", None)
            self.assertEqual(self.client.delete(f"{self.base}/versions/1").status_code, 204)
            resume.set()
            response = turn.result(15)
        self.assertEqual(chat_frames(response)[-1]["type"], "run.failed")
        self.assertEqual(self.exchange_versions(), [])

    def test_a_pin_and_a_delete_of_the_same_version_cannot_both_succeed(self):
        from threading import Barrier

        self.go_live()
        self.publish()
        barrier = Barrier(2)

        def attempt(call):
            barrier.wait(5)
            return call().status_code

        with ThreadPoolExecutor(2) as pool:
            pinned = pool.submit(attempt, lambda: self.pin("web", 1))
            deleted = pool.submit(attempt, lambda: self.client.delete(f"{self.base}/versions/1"))
            outcome = (pinned.result(15), deleted.result(15))
        remaining = {item["number"] for item in self.client.get(f"{self.base}/versions").json()}
        pin = self.channel("web")["version_pin"]
        self.assertIn(outcome, [(200, 409), (404, 204)])
        self.assertTrue(pin is None or pin in remaining)


def patch_embed(case, paused):
    from unittest.mock import patch
    return patch.object(case.services.agent.retrieval.models, "embed", side_effect=paused)


def patch_search(vectors, paused):
    from unittest.mock import patch
    return patch.object(vectors, "search", side_effect=paused)
