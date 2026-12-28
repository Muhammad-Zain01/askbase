from support import chat_result, chat_frames
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from app.core.errors import ServiceError
from test_assistant import POLICY, AssistantCase
from tests.version_names import named


class HistoryCase(AssistantCase):
    @property
    def history_url(self):
        return f"{self.base}/visitors"

    def ask(self, question="How long?", org_id=None, **fields):
        response = self.client.post(f"{self.public(org_id)}/chat", json={"question": question, **fields})
        self.assertEqual(response.status_code, 200, response.text)
        return chat_result(response)

    def history(self, org_id=None, **query):
        response = self.client.get(f"{self.base_of(org_id or self.org_id)}/visitors", params=query)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def age(self, exchange_id, days):
        """Moves an exchange back in time, as if it had been asked `days` ago."""
        with self.database() as db:
            db.execute("update visitor_exchanges set created_at = %s where id = %s",
                       ((datetime.now(timezone.utc) - timedelta(days=days)).isoformat(), exchange_id))


class RecordingTests(HistoryCase):
    def test_every_visitor_answer_is_kept_with_its_version_and_sources(self):
        self.go_live()
        answer = self.ask()
        page = self.history()
        self.assertEqual((page["total"], page["versions"]), (1, [1]))
        item = page["items"][0]
        self.assertEqual((item["id"], item["question"], item["answer"], item["version"], item["status"]),
                         (answer["id"], "How long?", "30 days. [1]", 1, "answered"))
        self.assertEqual([(s["filename"], s["page"], s["chunk"]) for s in item["sources"]], [("policy.md", None, 1)])
        self.assertNotIn("text", item["sources"][0])
        self.assertEqual((item["feedback"], item["unanswered"], item["evaluation_question_id"]), (None, False, None))

    def test_question_is_live_while_the_answer_is_pending(self):
        self.go_live()
        visitor = self.api.visitors
        generate = visitor.agent.chat
        observed = []

        def inspect_history(org_id, request, target, **options):
            items, total = visitor.history.search(org_id, status=None, feedback=None, version=None, limit=10, offset=0)
            observed.append((items[0]["id"], items[0]["status"], items[0]["answer"], total))
            return generate(org_id, request, target, **options)

        with patch.object(visitor.agent, "chat", side_effect=inspect_history), patch.object(visitor.updates, "publish") as publish:
            answer = self.ask()
        self.assertEqual(observed, [(answer["id"], "pending", "", 1)])
        self.assertEqual([args.args for args in publish.call_args_list], [(self.org_id,), (self.org_id,)])
        self.assertEqual(self.history()["items"][0]["status"], "answered")

    def test_failed_answer_removes_the_pending_exchange_and_notifies_viewers(self):
        self.go_live()
        visitor = self.api.visitors
        with patch.object(visitor.agent, "chat", side_effect=ServiceError(502, "Model unavailable")), patch.object(
            visitor.updates, "publish"
        ) as publish:
            response = self.client.post(f"{self.public()}/chat", json={"question": "How long?"})
        self.assertEqual(chat_frames(response)[-1]["type"], "run.failed")
        self.assertEqual([args.args for args in publish.call_args_list], [(self.org_id,), (self.org_id,)])
        self.assertEqual(self.history()["items"], [])

    def test_update_stream_requires_membership(self):
        other = "unknown"
        response = self.client.get(f"{self.base_of(other)}/visitors/updates")
        self.assertEqual(response.status_code, 404)

    def test_the_api_endpoint_is_recorded_too(self):
        self.go_live()
        key = self.create_key()["key"]
        body = self.respond(key).json()
        self.assertEqual([item["id"] for item in self.history()["items"]], [body["id"]])

    def test_unanswered_questions_are_flagged_and_can_be_filtered(self):
        self.go_live()
        self.ask("How long?")
        self.ask("Anything?")
        self.ask("Hi")
        page = self.history(status="no_answer")
        self.assertEqual([(i["question"], i["unanswered"]) for i in page["items"]], [("Anything?", True)])
        self.assertEqual(self.history()["total"], 3)
        self.assertEqual(self.client.get(self.history_url, params={"status": "bogus"}).status_code, 422)

    def test_newest_first_with_paging_and_a_version_filter(self):
        self.go_live()
        for n in range(3):
            self.ask(f"How long {n}?")
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        self.client.post(f"{self.base}/versions", json=named())
        self.ask("How long 3?")
        page = self.history(limit=2)
        self.assertEqual(([i["question"] for i in page["items"]], page["total"], page["versions"]),
                         (["How long 3?", "How long 2?"], 4, [2, 1]))
        self.assertEqual([i["question"] for i in self.history(limit=2, offset=2)["items"]], ["How long 1?", "How long 0?"])
        self.assertEqual([i["version"] for i in self.history(version=1)["items"]], [1, 1, 1])
        self.assertEqual(self.client.get(self.history_url, params={"limit": 101}).status_code, 422)

    def test_a_refused_question_leaves_nothing_behind(self):
        self.go_live()
        self.share(False)
        self.client.post(f"{self.public()}/chat", json={"question": "How long?"})
        self.assertEqual(self.history()["total"], 0)


class ConversationTests(HistoryCase):
    def set_presence(self, exchange_id, opened, revision, org_id=None):
        return self.client.post(f"{self.public(org_id)}/answers/{exchange_id}/presence",
                                json={"opened": opened, "revision": revision})

    def transcript(self, conversation_id):
        response = self.client.get(f"{self.history_url}/conversations/{conversation_id}")
        self.assertEqual(response.status_code, 200, response.text)
        return [item["id"] for item in response.json()["exchanges"]]

    def test_the_transcript_contains_all_linked_turns_in_order(self):
        self.go_live()
        first = self.ask("First?")["id"]
        other = self.ask("Separate chat?")["id"]
        second = self.ask("Second?", previous_exchange_id=first)["id"]
        self.upload("more.md", b"More information for the new version.")
        self.client.post(f"{self.base}/versions", json=named()).raise_for_status()
        third = self.ask("Third?", previous_exchange_id=second)["id"]
        self.assertEqual(self.transcript(first), [first, second, third])
        self.assertEqual(self.transcript(other), [other])
        self.assertEqual({item["conversation_id"] for item in self.history()["items"] if item["id"] != other}, {first})

    def test_cross_organization_ids_cannot_link_or_read_exchanges(self):
        self.go_live()
        other = self.create_org("Globex")
        self.go_live(other)
        foreign = self.ask(org_id=other)["id"]
        mine = self.ask(previous_exchange_id=foreign)["id"]
        self.assertEqual(self.transcript(mine), [mine])
        self.assertEqual(self.client.get(f"{self.history_url}/conversations/{foreign}").status_code, 404)

    def test_expired_turns_are_purged_before_loading_a_conversation(self):
        self.go_live()
        first = self.ask()["id"]
        last = self.ask(previous_exchange_id=first)["id"]
        self.age(first, 91)
        self.assertEqual(self.transcript(first), [last])
        self.assertEqual(self.client.get(f"{self.history_url}/{first}").status_code, 404)


    def test_sessions_list_one_row_with_feedback_counts_and_activity_status(self):
        other = self.create_org("Other")
        self.go_live()
        self.go_live(other)
        self.ask("Different organization?", org_id=other)
        ended = self.ask("Earlier session?")["id"]
        self.age(ended, 1)
        first = self.ask("First question?")["id"]
        last = self.ask("Follow-up?", previous_exchange_id=first)["id"]
        self.assertEqual(self.set_presence(last, True, 1).status_code, 204)
        for exchange, value in ((first, "up"), (last, "down")):
            self.client.post(f"{self.public()}/answers/{exchange}/feedback", json={"value": value}).raise_for_status()

        response = self.client.get(f"{self.history_url}/conversations", params={"limit": 1})
        self.assertEqual(response.status_code, 200, response.text)
        page = response.json()
        self.assertEqual(page["total"], 2)
        active = page["items"][0]
        self.assertEqual((active["id"], active["title"], active["status"]), (first, "First question?", "live"))
        self.assertEqual((active["exchange_count"], active["helpful_count"], active["unhelpful_count"]), (2, 1, 1))
        older = self.client.get(f"{self.history_url}/conversations", params={"limit": 1, "offset": 1}).json()["items"][0]
        self.assertEqual((older["id"], older["status"]), (ended, "ended"))
        self.assertEqual(self.client.get(f"{self.history_url}/conversations/{ended}").json()["status"], "ended")
        follow_up = self.ask("Back again?", previous_exchange_id=ended)["id"]
        self.assertEqual(self.set_presence(follow_up, True, 1).status_code, 204)
        self.assertEqual(self.client.get(f"{self.history_url}/conversations/{ended}").json()["status"], "live")

    def test_conversations_filter_by_channel_and_not_helpful_ratings(self):
        self.go_live()
        rated = self.ask("Rated down?")["id"]
        self.ask("Unrated?")
        self.client.post(f"{self.public()}/answers/{rated}/feedback", json={"value": "down"}).raise_for_status()
        url = f"{self.history_url}/conversations"

        down = self.client.get(url, params={"feedback": "down"}).json()
        self.assertEqual((down["total"], [item["id"] for item in down["items"]]), (1, [rated]))
        web, api = self.channel_id("web"), self.channel_id("api")
        self.assertEqual(self.client.get(url, params={"channel_id": web}).json()["total"], 2)
        self.assertEqual(self.client.get(url, params={"channel_id": api}).json()["total"], 0)
        self.assertEqual(self.client.get(url, params={"channel_id": api, "feedback": "down"}).json()["items"], [])
        self.assertEqual(self.client.get(url, params={"channel_id": "nobody"}).json()["total"], 0)
        self.assertEqual(self.client.get(url, params={"channel_id": ""}).status_code, 422)
        self.assertEqual(self.client.get(url, params={"feedback": "up"}).status_code, 422)

    def test_closing_ends_a_recent_conversation_and_ignores_an_old_heartbeat(self):
        self.go_live()
        exchange = self.ask()["id"]
        url = f"{self.history_url}/conversations/{exchange}"
        status = lambda: self.client.get(url).json()["status"]
        self.assertEqual(status(), "ended")
        self.assertEqual(self.set_presence(exchange, True, 10).status_code, 204)
        self.assertEqual(status(), "live")
        self.assertEqual(self.set_presence(exchange, False, 12).status_code, 204)
        self.assertEqual(self.set_presence(exchange, True, 11).status_code, 204)
        self.assertEqual(status(), "ended")
        self.assertEqual(self.set_presence(exchange, True, 13).status_code, 204)
        self.assertEqual(status(), "live")
        presence = self.api.visitors.presence
        presence.redis.expire(presence.key(self.org_id, exchange), 0)
        self.assertEqual(status(), "ended")

    def test_presence_can_only_be_recorded_for_an_exchange_in_its_organization(self):
        self.go_live()
        exchange = self.ask()["id"]
        other = self.create_org("Other")
        self.assertEqual(self.set_presence(exchange, True, 1, org_id=other).status_code, 404)
        self.assertEqual(self.client.get(f"{self.history_url}/conversations/{exchange}").json()["status"], "ended")


class SourcePassageTests(HistoryCase):
    def source_url(self, exchange, index=0, org_id=None):
        return f"{self.base_of(org_id or self.org_id)}/visitors/{exchange}/sources/{index}"

    def test_source_text_is_read_from_the_exchange_version_after_the_latest_version_changes(self):
        self.go_live()
        exchange = self.ask()["id"]
        old_document = self.history()["items"][0]["sources"][0]["document_id"]
        self.client.delete(f"{self.base}/documents/{old_document}").raise_for_status()
        self.upload("policy.md", b"Returns now close after ten days.").raise_for_status()
        self.client.post(f"{self.base}/versions", json=named()).raise_for_status()

        self.assertEqual(self.client.get(self.source_url(exchange)).json(), {"text": POLICY.decode()})
        newer = self.ask()["id"]
        self.assertEqual(self.client.get(self.source_url(newer)).json(), {"text": "Returns now close after ten days."})

        versions = self.services.versions
        with patch.object(versions, "retention", 1):
            versions.prune(self.org_id)
        response = self.client.get(self.source_url(exchange))
        self.assertEqual(response.status_code, 404)
        self.assertIn("original passage is no longer available", response.json()["detail"])

    def test_source_lookup_requires_a_retained_exchange_in_the_active_organization(self):
        self.go_live()
        exchange = self.ask()["id"]
        other = self.create_org("Other")
        self.assertEqual(self.client.get(self.source_url(exchange, org_id=other)).status_code, 404)
        self.assertEqual(self.client.get(self.source_url(exchange, index=1)).status_code, 404)
        self.age(exchange, 91)
        self.assertEqual(self.client.get(self.source_url(exchange)).status_code, 404)


class RetentionTests(HistoryCase):
    def test_old_exchanges_are_deleted_by_the_next_visitor(self):
        self.go_live()
        old = self.ask("Old question?")["id"]
        self.age(old, 91)
        self.ask("New question?")
        self.assertEqual([i["question"] for i in self.history()["items"]], ["New question?"])

    def test_old_exchanges_are_not_listed_even_when_no_visitor_asks(self):
        self.go_live()
        self.age(self.ask()["id"], 100)
        self.assertEqual(self.history()["total"], 0)

    def test_shortening_the_period_deletes_what_it_no_longer_covers(self):
        self.go_live()
        recent, older = self.ask("Recent?")["id"], self.ask("Older?")["id"]
        self.age(older, 10)
        self.assertEqual(self.client.patch(self.assistant_url, json={"history_retention_days": 7}).json()["history_retention_days"], 7)
        self.assertEqual([i["id"] for i in self.history()["items"]], [recent])
        self.assertEqual(self.client.get(f"{self.history_url}/{older}").status_code, 404)

    def test_each_organization_uses_its_own_period(self):
        other = self.create_org("Globex")
        self.go_live()
        self.go_live(other)
        self.client.patch(f"{self.base_of(other)}/assistant", json={"history_retention_days": 1})
        mine, theirs = self.ask()["id"], self.ask(org_id=other)["id"]
        self.age(mine, 30)
        self.age(theirs, 30)
        self.assertEqual((self.history()["total"], self.history(other)["total"]), (1, 0))


class FeedbackTests(HistoryCase):
    def rate(self, exchange_id, value, org_id=None):
        return self.client.post(f"{self.public(org_id)}/answers/{exchange_id}/feedback", json={"value": value})

    def test_a_visitor_can_rate_an_answer_and_change_their_mind(self):
        self.go_live()
        exchange = self.ask()["id"]
        self.assertEqual(self.rate(exchange, "down").status_code, 204)
        self.assertEqual(self.history()["items"][0]["feedback"], "down")
        self.assertEqual(self.history(feedback="down")["total"], 1)
        self.assertEqual(self.history(feedback="up")["total"], 0)
        self.rate(exchange, "up")
        self.assertEqual(self.history()["items"][0]["feedback"], "up")

    def test_a_key_can_rate_its_own_organizations_answers(self):
        self.go_live()
        key = self.create_key()["key"]
        exchange = self.respond(key).json()["id"]
        response = self.client.post(f"/api/v1/responses/{exchange}/feedback", json={"value": "up"},
                                    headers={"Authorization": f"Bearer {key}"})
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.history()["items"][0]["feedback"], "up")
        self.assertEqual(self.client.post(f"/api/v1/responses/{exchange}/feedback", json={"value": "up"}).status_code, 401)

    def test_bad_ratings_and_unknown_answers_are_refused(self):
        self.go_live()
        exchange = self.ask()["id"]
        self.assertEqual(self.rate(exchange, "meh").status_code, 422)
        self.assertEqual(self.rate("nothing", "up").status_code, 404)
        self.share(False)
        self.assertEqual(self.rate(exchange, "up").status_code, 404, "an assistant that is off takes no feedback")

    def test_an_answer_can_only_be_rated_through_its_own_organization(self):
        other = self.create_org("Globex")
        self.go_live()
        self.go_live(other)
        exchange = self.ask()["id"]
        self.assertEqual(self.rate(exchange, "down", org_id=other).status_code, 404)
        self.assertIsNone(self.history()["items"][0]["feedback"])
        key = self.create_key("Globex", org_id=other)["key"]
        response = self.client.post(f"/api/v1/responses/{exchange}/feedback", json={"value": "down"},
                                    headers={"Authorization": f"Bearer {key}"})
        self.assertEqual(response.status_code, 404)


class PromotionTests(HistoryCase):
    def promote(self, exchange_id, **changes):
        body = {"question": "How long do returns take?", "was_good": True, **changes}
        return self.client.post(f"{self.history_url}/{exchange_id}/promote", json=body)

    def questions(self):
        return self.client.get(f"{self.base}/evaluations/questions").json()["items"]

    def test_racing_promotions_insert_only_one_case(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        self.go_live()
        exchange = self.ask()["id"]
        barrier = Barrier(2)
        def attempt():
            barrier.wait(timeout=5)
            return self.promote(exchange).status_code
        with ThreadPoolExecutor(2) as pool:
            futures = [pool.submit(attempt) for _ in range(2)]
        self.assertEqual(sorted(f.result() for f in futures), [200, 409])
        self.assertEqual([q["id"] for q in self.questions()], [self.history()["items"][0]["evaluation_question_id"]])

    def test_a_person_turns_a_visitor_question_into_a_pending_evaluation_question(self):
        self.go_live()
        exchange = self.ask("How long?")["id"]
        response = self.promote(exchange)
        self.assertEqual(response.status_code, 200, response.text)
        saved, = self.questions()
        self.assertEqual({name: saved[name] for name in ("question", "good_answer", "bad_answer", "status", "expects", "origin")}, {
            "question": "How long do returns take?", "good_answer": "30 days.", "bad_answer": None, "status": "pending",
            "expects": "answer", "origin": "conversation"})
        self.assertEqual(response.json()["evaluation_question_id"], saved["id"])

    def test_a_question_is_promoted_once_until_its_evaluation_question_is_deleted(self):
        self.go_live()
        exchange = self.ask()["id"]
        saved = self.promote(exchange).json()["evaluation_question_id"]
        self.assertEqual(self.promote(exchange).status_code, 409)
        self.assertEqual(self.client.delete(f"{self.base}/evaluations/questions/{saved}").status_code, 204)
        self.assertIsNone(self.history()["items"][0]["evaluation_question_id"])
        self.assertEqual(self.promote(exchange).status_code, 200)

    def test_a_question_the_knowledge_does_not_cover_needs_no_answer(self):
        self.go_live()
        exchange = self.ask("Anything?")["id"]
        response = self.promote(exchange, question="Anything?")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([(q["expects"], q["good_answer"]) for q in self.questions()], [("not_covered", None)])

    def test_a_bad_answer_is_kept_beside_the_corrected_one(self):
        self.go_live()
        source = {"filename": "policy.md", "page": None, "quote": "within 30 days"}
        self.promote(self.ask()["id"], was_good=False, good_answer="Within 30 days of delivery.", sources=[source])
        self.promote(self.ask("Anything?")["id"], was_good=False, expects="not_covered")
        corrected, unknown = sorted(self.questions(), key=lambda item: item["expects"])
        self.assertEqual((corrected["good_answer"], corrected["bad_answer"], corrected["sources"]),
                         ("Within 30 days of delivery.", "30 days.", [source]))
        self.assertEqual((unknown["good_answer"], unknown["bad_answer"]), (None, "No evidence."))

    def test_a_bad_answer_can_wait_for_a_good_one_and_does_not_run(self):
        self.go_live()
        self.promote(self.ask()["id"], was_good=False)
        saved, = self.questions()
        self.assertEqual((saved["good_answer"], saved["bad_answer"], saved["status"]), (None, "30 days.", "pending"))
        url = f"{self.base}/evaluations"
        approved = {"question": saved["question"], "status": "approved"}
        self.assertEqual(self.client.patch(f"{url}/questions/{saved['id']}", json=approved).status_code, 422)
        self.assertEqual(self.client.post(f"{url}/runs", json={}).status_code, 422)
        edited = self.client.patch(f"{url}/questions/{saved['id']}", json={**approved, "good_answer": "Within 30 days."})
        self.assertEqual((edited.status_code, edited.json()["bad_answer"]), (200, "30 days."))

    def test_an_answer_too_long_to_test_is_refused(self):
        self.go_live()
        exchange = self.ask()["id"]
        with self.database() as db:
            db.execute("update visitor_exchanges set answer = %s where id = %s", ("x" * 8001, exchange))
        self.assertEqual(self.promote(exchange).status_code, 422)
        self.assertEqual(self.questions(), [])

    def test_what_an_evaluation_will_miss_is_said_even_when_activity_is_hidden(self):
        self.go_live()
        first = self.ask()
        followed = self.ask(previous_exchange_id=first["id"])
        with self.database() as db:
            db.execute("update visitor_exchanges set steps = %s where id = %s",
                       ('[{"name": "find_people", "status": "complete"}]', first["id"]))
        self.client.patch(f"{self.base}/tools/activity", json={"workspace_activity": False})
        notes = {item["id"]: (item["used_other_tools"], item["follow_up"]) for item in self.history()["items"]}
        self.assertEqual(notes, {first["id"]: (True, False), followed["id"]: (False, True)})

    def test_blank_long_and_unknown_values_are_refused(self):
        self.go_live()
        exchange = self.ask()["id"]
        for changes in ({"was_good": False, "good_answer": " "}, {"question": " "}, {"was_good": False, "expects": "greeting"},
                        {"question": "x" * 1001}, {"status": "approved"}, {"was_good": None}, {"good_answer": "Mine."},
                        {"expects": "not_covered"}, {"was_good": False, "bad_answer": "Mine."}):
            with self.subTest(changes=changes):
                self.assertEqual(self.promote(exchange, **changes).status_code, 422)
        self.assertEqual(self.questions(), [])


class HistoryIsolationTests(HistoryCase):
    def test_history_belongs_to_one_organization(self):
        other = self.create_org("Globex")
        self.go_live()
        exchange = self.ask()["id"]
        self.assertEqual(self.history(other)["total"], 0)
        self.assertEqual(self.client.get(f"{self.base_of(other)}/visitors/{exchange}").status_code, 404)
        self.assertEqual(self.client.post(f"{self.base_of(other)}/visitors/{exchange}/promote", json={
            "question": "Q", "was_good": True}).status_code, 404)
        self.assertEqual(self.history()["total"], 1)

    def test_every_history_route_needs_a_known_organization(self):
        for method, path in (("get", ""), ("get", "/x"), ("post", "/x/promote")):
            response = getattr(self.client, method)(f"/api/v1/orgs/nobody/visitors{path}", **({"json": {}} if method == "post" else {}))
            self.assertEqual(response.status_code, 404, (method, path))
