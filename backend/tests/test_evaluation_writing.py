"""Questions and good answers written from documents. The model is local and quotes what it is given."""
from app.services.evaluation_prompts import DRAFT_ANSWER, WRITE_QUESTIONS
from app.services.evaluation_writer import sample, share
from evaluation_fixture import EvaluationHarness, asked_of, evaluator_or_answer, says

POLICY = "Returns are accepted within 30 days."


class WritingCase(EvaluationHarness):
    def setUp(self):
        super().setUp()
        self.others = evaluator_or_answer(self.provider)
        self.written = []  # The data of every request to write questions.
        self.reply = self.one_for_each
        self.drafted = lambda data: {"covered": False}
        self.provider.structured = self.structured

    def structured(self, body):
        if data := asked_of(body, WRITE_QUESTIONS):
            self.written.append(data)
            return says({"questions": self.reply(data)})
        if data := asked_of(body, DRAFT_ANSWER):
            return says(self.drafted(data))
        return self.others(body)

    @staticmethod
    def one_for_each(data):
        """As many questions as asked for, each quoting the first passage."""
        text = data["passages"][0]["text"]
        return [{"question": f"{text} Part {number}?", "good_answer": text, "quotes": [{"passage": 1, "quote": text}]}
                for number in range(data["count"])]

    def document(self, name, text):
        self.upload(name, text.encode())
        return next(item["id"] for item in self.client.get(f"{self.base}/documents").json() if item["filename"] == name)

    def three(self):
        return [self.document(f"{name}.md", f"The {name} plan costs {price} dollars.")
                for name, price in (("small", 5), ("medium", 10), ("large", 20))]

    def generate(self, documents, count):
        return self.client.post(f"{self.url}/questions/generate", json={"document_ids": documents, "count": count})

    def questions(self):
        return self.client.get(f"{self.url}/questions").json()["items"]


class GenerationTests(WritingCase):
    def test_questions_are_spread_over_the_documents_and_wait_for_review(self):
        started = self.generate(self.three(), 9)
        self.assertEqual(started.status_code, 202, started.text)
        self.work()
        job = self.job(started.json())
        self.assertEqual((job["status"], job["completed"], job["total"], job["title"]), ("completed", 3, 3, "3 documents"))
        questions = self.questions()
        self.assertEqual({(item["status"], item["origin"]) for item in questions}, {("pending", "generated")})
        self.assertEqual(sorted(item["sources"][0]["filename"] for item in questions),
                         ["large.md"] * 3 + ["medium.md"] * 3 + ["small.md"] * 3)
        self.assertEqual(set(questions[0]["sources"][0]), {"filename", "page", "quote"})

    def test_a_question_without_an_exact_quote_or_asked_before_is_not_saved(self):
        self.add("How long  are RETURNS accepted")
        document = self.client.get(f"{self.base}/documents").json()[0]["id"]
        good = {"good_answer": "30 days.", "quotes": [{"passage": 1, "quote": "within  30\ndays"}]}
        self.reply = lambda data: [
            {**good, "question": "How long are returns accepted?"},
            {**good, "question": "Changed quote?", "quotes": [{"passage": 1, "quote": "within thirty days"}]},
            {**good, "question": "Unknown passage?", "quotes": [{"passage": 9, "quote": "30 days"}]},
            {**good, "question": "Is there a time limit?"},
            {**good, "question": "Is there a time limit"},
        ]
        self.generate([document], 5)
        self.work()
        self.assertEqual([item["question"] for item in self.questions() if item["origin"] == "generated"], ["Is there a time limit?"])

    def test_a_retry_writes_for_the_remaining_documents_only(self):
        started = self.generate(self.three(), 6).json()
        writer = self.reply

        def stop_after_the_first(data):
            self.service.stop_event.set()
            return writer(data)

        self.reply = stop_after_the_first
        self.work()
        job = self.job(started)
        self.assertEqual((job["status"], job["completed"], len(self.questions())), ("failed", 1, 2))
        self.service.stop_event.clear()
        self.reply = writer
        self.written.clear()
        self.assertEqual(self.retry(started).status_code, 202)
        self.work()
        self.assertEqual([data["passages"][0]["source"] for data in self.written], ["medium.md", "large.md"])
        self.assertEqual((self.job(started)["status"], len(self.questions())), ("completed", 6))

    def test_a_document_that_is_gone_or_not_ready_is_refused_before_any_call(self):
        document = self.document("late.md", "Late text.")
        with self.database() as db:
            db.execute("update documents set status = 'processing' where id = %s", (document,))
        before = len(self.provider.requests)
        self.assertEqual(self.generate([document], 1).status_code, 409)
        self.assertEqual(self.generate(["missing"], 1).status_code, 404)
        for body in ({"document_ids": [], "count": 1}, {"document_ids": [document], "count": 51}, {"document_ids": [document], "count": 0}):
            self.assertEqual(self.client.post(f"{self.url}/questions/generate", json=body).status_code, 422)
        self.assertEqual(len(self.provider.requests), before)
        self.assertEqual(self.repo.queued_ids(self.org_id), [])

    def test_fewer_questions_than_documents_still_reach_across_them(self):
        started = self.generate(self.three(), 2).json()
        self.work()
        self.assertEqual(self.job(started)["total"], 2)
        self.assertEqual(len(self.questions()), 2)

    def test_the_model_is_told_what_this_document_was_already_asked(self):
        small, medium, _ = self.three()
        for _ in range(2):
            self.generate([small, medium], 2)
            self.work()
        self.assertEqual([data["already_asked"] for data in self.written],
                         [[], [], ["The small plan costs 5 dollars. Part 0?"], ["The medium plan costs 10 dollars. Part 0?"]])

    def test_a_job_that_wrote_nothing_says_so(self):
        self.reply = lambda data: []
        started = self.generate(self.three(), 3).json()
        self.work()
        job = self.job(started)
        self.assertEqual(job["status"], "failed")
        self.assertIn("No new questions", job["error"])

    def test_the_limit_of_questions_is_checked_before_a_job_starts(self):
        documents = self.three()
        with self.database() as db:
            db.execute("insert into evaluation_questions (id,org_id,question,expects,sources,origin,status,created_at) "
                       "select 'q' || n, %s, 'Q' || n, 'not_covered', '[]', 'written', 'pending', 'x' from generate_series(1, 495) n", (self.org_id,))
        self.assertEqual(self.generate(documents, 6).status_code, 409)
        self.assertEqual(self.generate(documents, 5).status_code, 202)

    def test_every_call_is_in_the_ledger_as_generation(self):
        self.generate(self.three(), 3)
        self.work()
        with self.database() as db:
            rows = db.execute("select operation, count(*) from usage_attempts where channel = 'generation' group by 1").fetchall()
        self.assertEqual([tuple(row) for row in rows], [("generate", 3)])


class DraftTests(WritingCase):
    def ask(self, question="How long are returns accepted?"):
        return self.client.post(f"{self.url}/draft-answer", json={"question": question})

    def test_a_drafted_answer_comes_with_its_sources_and_is_not_saved(self):
        self.drafted = lambda data: {"covered": True, "good_answer": "30 days.", "quotes": [
            {"passage": 1, "quote": POLICY}, {"passage": 1, "quote": "not in the passage"}]}
        response = self.ask()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), {"good_answer": "30 days.", "sources": [{"filename": "policy.md", "page": None, "quote": POLICY}]})
        self.assertEqual(self.questions(), [])

    def test_a_question_the_documents_do_not_cover(self):
        self.assertEqual(self.ask().json(), {"good_answer": None, "sources": []})

    def test_an_answer_nothing_supports_is_not_offered(self):
        self.drafted = lambda data: {"covered": True, "good_answer": "90 days.", "quotes": [{"passage": 1, "quote": "90 days"}]}
        response = self.ask()
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("90", response.text)

    def test_an_empty_draft_covers_nothing_and_asks_no_model(self):
        document = self.client.get(f"{self.base}/documents").json()[0]["id"]
        self.client.delete(f"{self.base}/documents/{document}")
        before = len(self.provider.requests)
        self.assertEqual(self.ask().json(), {"good_answer": None, "sources": []})
        self.assertEqual(len(self.provider.requests), before)


class IsolationTests(WritingCase):
    def test_another_organization_can_neither_use_nor_see_the_documents(self):
        document = self.client.get(f"{self.base}/documents").json()[0]["id"]
        other = f"{self.base_of(self.create_org('Beta'))}/evaluations"
        self.assertEqual(self.client.post(f"{other}/questions/generate", json={"document_ids": [document], "count": 1}).status_code, 404)
        self.assertEqual(self.client.post(f"{other}/draft-answer", json={"question": "How long?"}).json(), {"good_answer": None, "sources": []})
        started = self.generate([document], 1).json()
        self.assertEqual(self.client.get(f"{other}/jobs/{started['job_id']}").status_code, 404)


def test_shares_are_even_and_samples_reach_the_whole_document():
    assert share(9, 3) == [3, 3, 3]
    assert share(10, 3) == [3, 3, 4]
    assert share(2, 4) == [0, 1, 0, 1]
    assert sample(list(range(4)), 10) == [0, 1, 2, 3]
    assert sample(list(range(100)), 10) == list(range(0, 100, 10))
