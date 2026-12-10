import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

from test_assistant import AssistantCase


class HistoryCase(AssistantCase):
    @property
    def history_url(self):
        return f"{self.base}/visitors"

    def ask(self, question="How long?", org_id=None, **fields):
        response = self.client.post(f"{self.public(org_id)}/chat", json={"question": question, **fields})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def history(self, org_id=None, **query):
        response = self.client.get(f"{self.base_of(org_id or self.org_id)}/visitors", params=query)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def age(self, exchange_id, days):
        """Moves an exchange back in time, as if it had been asked `days` ago."""
        with sqlite3.connect(Path(self.storage.name) / "rag.sqlite3") as db:
            db.execute("update visitor_exchanges set created_at = ? where id = ?",
                       ((datetime.now(timezone.utc) - timedelta(days=days)).isoformat(), exchange_id))


class RecordingTests(HistoryCase):
    def test_every_visitor_answer_is_kept_with_its_release_and_sources(self):
        self.go_live()
        answer = self.ask()
        page = self.history()
        self.assertEqual((page["total"], page["releases"]), (1, [1]))
        item = page["items"][0]
        self.assertEqual((item["id"], item["question"], item["answer"], item["release"], item["status"]),
                         (answer["id"], "How long?", "30 days. [1]", 1, "answered"))
        self.assertEqual([(s["filename"], s["page"], s["chunk"]) for s in item["sources"]], [("policy.md", None, 1)])
        self.assertNotIn("text", item["sources"][0])
        self.assertEqual((item["feedback"], item["unanswered"], item["promoted_case_id"]), (None, False, None))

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

    def test_newest_first_with_paging_and_a_release_filter(self):
        self.go_live()
        for n in range(3):
            self.ask(f"How long {n}?")
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        self.client.post(f"{self.base}/releases")
        self.ask("How long 3?")
        page = self.history(limit=2)
        self.assertEqual(([i["question"] for i in page["items"]], page["total"], page["releases"]),
                         (["How long 3?", "How long 2?"], 4, [2, 1]))
        self.assertEqual([i["question"] for i in self.history(limit=2, offset=2)["items"]], ["How long 1?", "How long 0?"])
        self.assertEqual([i["release"] for i in self.history(release=1)["items"]], [1, 1, 1])
        self.assertEqual(self.client.get(self.history_url, params={"limit": 101}).status_code, 422)

    def test_a_refused_question_leaves_nothing_behind(self):
        self.go_live()
        self.client.patch(self.assistant_url, json={"published": False})
        self.client.post(f"{self.public()}/chat", json={"question": "How long?"})
        self.assertEqual(self.history()["total"], 0)


class ConversationTests(HistoryCase):
    def transcript(self, exchange_id):
        response = self.client.get(f"{self.history_url}/{exchange_id}/conversation")
        self.assertEqual(response.status_code, 200, response.text)
        return [item["id"] for item in response.json()]

    def test_the_transcript_contains_all_linked_turns_in_order(self):
        self.go_live()
        first = self.ask("First?")["id"]
        other = self.ask("Separate chat?")["id"]
        second = self.ask("Second?", previous_exchange_id=first)["id"]
        self.upload("more.md", b"More information for the new release.")
        self.client.post(f"{self.base}/releases").raise_for_status()
        third = self.ask("Third?", previous_exchange_id=second)["id"]
        for selected in (first, second, third):
            self.assertEqual(self.transcript(selected), [first, second, third])
        self.assertEqual(self.transcript(other), [other])

    def test_cross_organization_ids_cannot_link_or_read_exchanges(self):
        self.go_live()
        other = self.create_org("Globex")
        self.go_live(other)
        foreign = self.ask(org_id=other)["id"]
        mine = self.ask(previous_exchange_id=foreign)["id"]
        self.assertEqual(self.transcript(mine), [mine])
        self.assertEqual(self.client.get(f"{self.history_url}/{foreign}/conversation").status_code, 404)

    def test_expired_turns_are_purged_before_loading_a_conversation(self):
        self.go_live()
        first = self.ask()["id"]
        last = self.ask(previous_exchange_id=first)["id"]
        self.age(first, 91)
        self.assertEqual(self.transcript(last), [last])
        self.assertEqual(self.client.get(f"{self.history_url}/{first}/conversation").status_code, 404)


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
        self.client.patch(self.assistant_url, json={"published": False})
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
        body = {"document_id": self.doc_id(), "question": "How long do returns take?",
                "reference_answer": "Returns are accepted within 30 days.", **changes}
        return self.client.post(f"{self.history_url}/{exchange_id}/promote", json=body)

    def doc_id(self):
        return self.client.get(f"{self.base}/documents").json()[0]["id"]

    def test_a_person_turns_a_visitor_question_into_a_draft_evaluation_question(self):
        self.go_live()
        exchange = self.ask("How long?")["id"]
        response = self.promote(exchange)
        self.assertEqual(response.status_code, 200, response.text)
        case_id = response.json()["promoted_case_id"]
        cases = self.client.get(f"{self.base}/evaluations/cases", params={"review_status": "pending"}).json()
        case = next(c for c in cases["items"] if c["id"] == case_id)
        self.assertEqual((case["question"], case["reference_answer"], case["review_status"], case["kind"]),
                         ("How long do returns take?", "Returns are accepted within 30 days.", "pending", "answer"))
        self.assertEqual(self.history()["items"][0]["promoted_case_id"], case_id)

    def test_a_question_is_promoted_once_until_its_evaluation_question_is_deleted(self):
        self.go_live()
        exchange = self.ask()["id"]
        case_id = self.promote(exchange).json()["promoted_case_id"]
        self.assertEqual(self.promote(exchange).status_code, 409)
        self.assertEqual(self.client.delete(f"{self.base}/evaluations/cases/{case_id}").status_code, 204)
        self.assertIsNone(self.history()["items"][0]["promoted_case_id"])
        self.assertEqual(self.promote(exchange).status_code, 200)

    def test_an_unanswered_question_can_become_an_unanswerable_test(self):
        self.go_live()
        exchange = self.ask("Anything?")["id"]
        response = self.promote(exchange, question="Anything?", reference_answer="The documents do not say.", kind="unanswerable")
        self.assertEqual(response.status_code, 200, response.text)

    def test_the_reference_answer_is_written_by_a_person_and_the_document_must_exist(self):
        self.go_live()
        exchange = self.ask()["id"]
        for changes in ({"reference_answer": "  "}, {"reference_answer": ""}, {"question": " "}, {"kind": "greeting"},
                        {"question": "x" * 1001}):
            with self.subTest(changes=changes):
                self.assertEqual(self.promote(exchange, **changes).status_code, 422)
        self.assertEqual(self.client.post(f"{self.history_url}/{exchange}/promote",
                                          json={"question": "Q", "reference_answer": "A"}).status_code, 422)
        self.assertEqual(self.promote(exchange, document_id="missing").status_code, 404)
        self.assertEqual(self.history()["items"][0]["promoted_case_id"], None)


class HistoryIsolationTests(HistoryCase):
    def test_history_belongs_to_one_organization(self):
        other = self.create_org("Globex")
        self.go_live()
        exchange = self.ask()["id"]
        self.assertEqual(self.history(other)["total"], 0)
        self.assertEqual(self.client.get(f"{self.base_of(other)}/visitors/{exchange}").status_code, 404)
        self.assertEqual(self.client.post(f"{self.base_of(other)}/visitors/{exchange}/promote", json={
            "document_id": "x", "question": "Q", "reference_answer": "A"}).status_code, 404)
        self.assertEqual(self.history()["total"], 1)

    def test_an_exchange_cannot_be_turned_into_another_organizations_question(self):
        other = self.create_org("Globex")
        self.go_live()
        self.upload("globex.md", b"Globex sells anvils.", org_id=other)
        exchange = self.ask()["id"]
        theirs = self.client.get(f"{self.base_of(other)}/documents").json()[0]["id"]
        response = self.client.post(f"{self.history_url}/{exchange}/promote", json={
            "document_id": theirs, "question": "Q?", "reference_answer": "A."})
        self.assertEqual(response.status_code, 404)

    def test_every_history_route_needs_a_known_organization(self):
        for method, path in (("get", ""), ("get", "/x"), ("post", "/x/promote")):
            response = getattr(self.client, method)(f"/api/v1/orgs/nobody/visitors{path}", **({"json": {}} if method == "post" else {}))
            self.assertEqual(response.status_code, 404, (method, path))
