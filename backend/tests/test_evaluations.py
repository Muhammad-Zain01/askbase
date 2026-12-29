import unittest
from threading import Event, Thread
from unittest.mock import patch

import httpx
import pytest
from kombu.exceptions import OperationalError
from openai import APIConnectionError, APIStatusError, APITimeoutError
from sqlalchemy import event
from sqlalchemy.exc import IntegrityError

from app.core.errors import ServiceError, is_outage, safe_error_message
from app.core.providers import PROVIDERS
from app.models.evaluation import EvaluationJob, EvaluationQuestion
from app.repositories import evaluation_repository
from evaluation_fixture import QUESTION, EvaluationHarness
from tests.version_names import named

REQUEST = httpx.Request("POST", "https://provider.test/chat/completions")


def provider_error(status):
    return APIStatusError("secret provider text", response=httpx.Response(status, request=REQUEST), body=None)


class QuestionTests(EvaluationHarness):
    def listed(self, **params):
        return self.client.get(f"{self.url}/questions", params=params).json()

    def test_questions_are_listed_newest_first_with_filters_and_counts(self):
        first = self.add()
        second = self.add("Does it cost 100% more?", status="pending")
        everything = self.listed()

        assert [item["id"] for item in everything["items"]] == [second["id"], first["id"]]
        assert (everything["total"], everything["counts"]) == (2, {"pending": 1, "approved": 1})
        assert [item["id"] for item in self.listed(status="approved")["items"]] == [first["id"]]
        assert [item["id"] for item in self.listed(q="100%")["items"]] == [second["id"]]
        assert self.listed(q="LONG ARE")["total"] == 1
        assert self.listed(q="_")["total"] == 0  # Text, not a wildcard.
        page = self.listed(limit=1, offset=1)
        assert ([item["id"] for item in page["items"]], page["total"]) == ([first["id"]], 2)
        assert self.client.get(f"{self.url}/questions", params={"status": "rejected"}).status_code == 422

    def test_a_written_question_waits_for_approval_and_keeps_its_sources(self):
        source = {"filename": "policy.md", "page": None, "quote": "within 30 days"}
        saved = self.client.post(f"{self.url}/questions", json={
            "question": " How long? ", "good_answer": "30 days.", "sources": [source]}).json()
        assert {name: saved[name] for name in ("question", "expects", "good_answer", "bad_answer", "sources", "origin", "status")} == {
            "question": "How long?", "expects": "answer", "good_answer": "30 days.", "bad_answer": None,
            "sources": [source], "origin": "written", "status": "pending"}

    def test_a_question_that_expects_an_answer_needs_one_before_it_is_approved(self):
        body = {"question": "How long?", "status": "approved"}
        refused = self.client.post(f"{self.url}/questions", json=body)
        assert (refused.status_code, refused.json()["detail"]) == (422, "Write a good answer before you approve this question.")

        saved = self.client.post(f"{self.url}/questions", json={**body, "status": "pending"}).json()
        path = f"{self.url}/questions/{saved['id']}"
        assert self.client.patch(path, json=body).status_code == 422
        assert self.listed()["counts"] == {"pending": 1, "approved": 0}
        assert self.client.patch(path, json={**body, "good_answer": "30 days."}).json()["status"] == "approved"

    def test_the_database_refuses_an_approved_question_without_a_good_answer(self):
        with pytest.raises(IntegrityError), self.repo.write(self.org_id) as session:
            session.add(EvaluationQuestion(id="x", org_id=self.org_id, question="Q", expects="answer", sources=[],
                                           origin="written", status="approved", created_at="t"))

    def test_a_question_that_expects_no_answer_holds_none(self):
        source = {"filename": "policy.md", "quote": "within 30 days"}
        saved = self.add(expects="not_covered", sources=[source])
        assert (saved["good_answer"], saved["sources"], saved["status"]) == (None, [], "approved")

    def test_unknown_fields_blank_text_and_long_text_are_refused(self):
        for change in ({"question": " "}, {"good_answer": ""}, {"question": "x" * 1001}, {"bad_answer": "No"},
                       {"origin": "agent"}, {"expects": "greeting"}, {"status": "rejected"}):
            with self.subTest(change):
                body = {"question": "Q?", "good_answer": "A.", **change}
                assert self.client.post(f"{self.url}/questions", json=body).status_code == 422

    def test_an_organization_has_a_limited_number_of_questions(self):
        with patch.object(evaluation_repository, "MAX_QUESTIONS", 1):
            self.add()
            assert self.client.post(f"{self.url}/questions", json={"question": "One more?"}).status_code == 409
        assert self.listed()["total"] == 1

    def test_editing_or_deleting_a_question_leaves_a_queued_run_as_it_was(self):
        question = self.add()
        started = self.start()
        path = f"{self.url}/questions/{question['id']}"
        assert self.client.patch(path, json={"question": "Other?", "good_answer": "Other.", "status": "approved"}).status_code == 200
        assert self.client.delete(path).status_code == 204
        assert self.client.delete(path).status_code == 404
        self.work()
        result = self.result(started["run_id"], question["id"])
        assert (result["question"], result["good_answer"], result["verdict"]) == (QUESTION, "30 days.", "passed")


class RunTests(EvaluationHarness):
    def test_only_approved_questions_run(self):
        refused = self.client.post(f"{self.url}/runs", json={})
        assert (refused.status_code, refused.json()["detail"]) == (422, "Approve at least one question before running an evaluation.")
        self.add("Pending?", status="pending")
        self.add("Unanswered?", good_answer=None, status="pending")
        assert self.client.post(f"{self.url}/runs", json={}).status_code == 422

        approved = self.add()
        report = self.evaluate()
        assert report["total"] == 1
        assert [item["question_id"] for item in self.results(report["id"])] == [approved["id"]]

    def test_a_report_says_what_passed_what_failed_and_why(self):
        good = self.add()
        wrong = self.add("How long is the return window?", "14 days.")
        missing = self.add("Anything?", expects="not_covered")
        report = self.evaluate()

        assert {name: report[name] for name in ("target", "status", "total", "passed", "failed", "not_graded")} == {
            "target": "draft", "status": "completed", "total": 3, "passed": 2, "failed": 1, "not_graded": 0}
        assert report["judge"] == self.client.get(f"{self.url}/settings").json()
        lines = self.results(report["id"])
        assert [(line["question_id"], line["verdict"], line["summary"], line["problems"]) for line in lines] == [
            (good["id"], "passed", "", []), (wrong["id"], "failed", "It does not say: 14 days", ["missed"]), (missing["id"], "passed", "", [])]
        assert set(lines[0]) == {"question_id", "question", "fingerprint", "verdict", "summary", "problems"}

        result = self.result(report["id"], wrong["id"])
        assert (result["good_answer"], result["cause"]) == ("14 days.", "wrong")
        assert result["gap"] == {"right": [], "missed": ["14 days"], "wrong": [], "made_up": []}
        tested = result["tested"]
        assert (tested["answer"], tested["searched"]) == ("30 days. [1]", True)
        assert [passage["text"] for passage in tested["passages"]] == ["Returns are accepted within 30 days."]
        assert [source["filename"] for source in tested["citations"]] == ["policy.md"]
        assert self.client.get(f"{self.base}/sessions").json() == []

    def test_an_answer_without_a_search_is_recorded_as_such(self):
        question = self.add("Hello", "Hello")
        report = self.evaluate()
        assert self.result(report["id"], question["id"])["tested"]["searched"] is False

    def test_the_draft_and_a_version_are_tested_and_left_as_they_were(self):
        question = self.add()
        self.client.post(f"{self.base}/versions", json=named()).raise_for_status()
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        self.client.patch(f"{self.base}/settings", json={"chat_model": "test/newer"}).raise_for_status()

        def saved():
            return (self.services.vectors.passages(self.org_id, "draft"), self.services.vectors.passages(self.org_id, 1),
                    self.client.get(f"{self.base}/versions").json(), self.client.get(f"{self.base}/assistant").json())

        before = saved()
        for target, name, model, files in (("draft", "draft", "test/newer", {"policy.md", "exchanges.md"}),
                                           ("latest", "v1", PROVIDERS["openrouter"].default_model, {"policy.md"})):
            with self.subTest(target):
                report = self.evaluate(target)
                assert (report["target"], report["status"], report["passed"]) == (name, "completed", 1)
                tested = self.result(report["id"], question["id"])["tested"]
                assert {passage["filename"] for passage in tested["passages"]} == files
                assert self.repo.saved_run(self.org_id, report["id"])["config"]["settings"]["chat_model"] == model
        assert saved() == before

    def test_a_run_needs_a_real_target(self):
        self.add()
        for target, status in (("latest", 409), ("v4", 404), ("soon", 422)):
            assert self.client.post(f"{self.url}/runs", json={"target": target}).status_code == status

    def test_an_empty_draft_is_tested_and_continues(self):
        self.add("Hello", "Hello")
        self.add("Hi", "Hello")
        document, = self.client.get(f"{self.base}/documents").json()
        self.client.delete(f"{self.base}/documents/{document['id']}").raise_for_status()
        started = self.stopped_run()
        assert (self.job(started)["status"], self.repo.saved_run(self.org_id, started["run_id"])["draft_hash"]) == ("failed", "empty")
        self.retry(started).raise_for_status()
        self.work()
        assert (self.report(started)["status"], self.report(started)["not_graded"]) == ("completed", 0)
        stopped = self.stopped_run()
        self.upload()
        assert "The Draft changed" in self.retry(stopped).json()["detail"]

    def stopped_run(self):
        started = self.start()
        with patch.object(self.service.model, "judge", side_effect=provider_error(401)):
            self.work()
        return started

    def test_a_run_keeps_the_settings_it_was_made_with(self):
        self.add()
        self.start()
        self.client.patch(f"{self.base}/assistant", json={"instructions": "New instructions."}).raise_for_status()
        self.work()
        assert all("New instructions." not in str(body) for _, body in self.provider.requests)

    def test_questions_keep_their_order_and_their_fingerprint(self):
        questions = [self.add(f"Question {number}") for number in range(5)]
        first = self.results(self.evaluate()["id"])
        assert [line["question"] for line in first] == [item["question"] for item in questions]
        edited = {"question": "Question 0", "good_answer": "Another.", "status": "approved"}
        self.client.patch(f"{self.url}/questions/{questions[0]['id']}", json=edited).raise_for_status()
        second = self.results(self.evaluate()["id"])
        assert [a["fingerprint"] == b["fingerprint"] for a, b in zip(first, second, strict=True)] == [False] + [True] * 4

    def test_a_version_in_a_queued_run_is_neither_deleted_nor_pruned(self):
        self.add()
        for _ in range(2):
            self.client.post(f"{self.base}/versions", json=named()).raise_for_status()
        self.start("v1")
        url = f"{self.base}/versions"
        assert next(item for item in self.client.get(url).json() if item["number"] == 1)["in_use"]
        refused = self.client.delete(f"{url}/1")
        assert (refused.status_code, refused.json()["detail"]) == (409, "Wait for the evaluation using this version to finish.")
        self.services.versions.retention = 1
        self.services.versions.prune(self.org_id)
        assert [item["number"] for item in self.client.get(url).json()] == [2, 1]
        self.work()
        assert self.client.delete(f"{url}/1").status_code == 204

    def test_only_a_draft_run_holds_the_draft(self):
        self.add()
        self.client.post(f"{self.base}/versions", json=named()).raise_for_status()
        free = []
        judge = self.service.model.judge

        def watch(*arguments):
            lock = self.services.vectors.corpus_lock(self.org_id)
            free.append(lock.acquire(blocking=False))
            if free[-1]:
                lock.release()
            return judge(*arguments)

        with patch.object(self.service.model, "judge", side_effect=watch):
            self.evaluate("v1")
            self.evaluate("draft")
        assert free == [True, False]

    def test_an_upload_waits_in_the_queue_while_the_draft_is_held(self):
        held, done = Event(), Event()

        def hold():
            with self.services.vectors.corpus_lock(self.org_id):
                held.set()
                done.wait(5)

        thread = Thread(target=hold)
        thread.start()
        held.wait(5)
        try:
            response = self.upload("new.txt", execute=False)
            assert response.status_code == 202
            assert self.services.ingestion_jobs.repository.get(self.org_id, response.json()["job_id"])["status"] == "queued"
        finally:
            done.set()
            thread.join()

    def test_a_report_is_deleted_with_its_job_and_results_once_it_is_done(self):
        question = self.add()
        started = self.start()
        path = f"{self.url}/runs/{started['run_id']}"
        assert self.client.delete(path).status_code == 409
        self.work()
        assert len(self.results(started["run_id"])) == 1
        assert self.client.delete(path).status_code == 204
        for gone in (path, f"{path}/results", f"{path}/results/{question['id']}", f"{self.url}/jobs/{started['job_id']}"):
            assert self.client.get(gone).status_code == 404
        assert self.client.get(f"{self.url}/questions").json()["total"] == 1

    def test_lists_use_the_same_number_of_statements_for_one_and_for_a_hundred(self):
        for number in range(100):
            self.repo.add_question(self.org_id, {"question": f"Question {number}", "expects": "not_covered", "sources": [],
                                                 "origin": "written", "status": "approved"})
        started = self.start()
        statements = []

        def finish(count):
            questions = self.repo.saved_run(self.org_id, started["run_id"])["questions"]
            done = len(self.results(started["run_id"]))
            for item in questions[done:count]:
                self.repo.save_result(self.org_id, started["job_id"], started["run_id"], item["id"],
                                      {"verdict": "passed", "summary": "", "cause": None, "data": {"tested": None}})

        def count(path, rows):
            statements.clear()
            assert len(self.client.get(path).json()) == rows
            return len(statements)

        listener = lambda *arguments: statements.append(arguments[2])  # noqa: E731
        event.listen(self.repo.engine, "before_cursor_execute", listener)
        self.addCleanup(event.remove, self.repo.engine, "before_cursor_execute", listener)
        results = f"{self.url}/runs/{started['run_id']}/results"
        finish(1)
        one = count(f"{self.url}/runs", 1), count(results, 1)
        finish(100)
        for _ in range(99):
            self.repo.create_run(self.org_id, "draft", "Draft", self.repo.saved_run(self.org_id, started["run_id"])["config"])
        assert (count(f"{self.url}/runs", 100), count(results, 100)) == one


class FailureTests(EvaluationHarness):
    """What a run does when something else than the assistant fails."""

    def setUp(self):
        super().setUp()
        self.questions = [self.add(), self.add("How long is the return window?"), self.add("When can I return it?")]

    def failing(self, name, error, at=1):
        """Fails one call, counted from 0, and lets the others through."""
        owner = {"judge": self.service.model, "evaluate": self.service.agent}[name]
        real, calls = getattr(owner, name), []

        def call(*arguments, **options):
            calls.append(arguments)
            if len(calls) == at + 1:
                raise error
            return real(*arguments, **options)

        return patch.object(owner, name, side_effect=call)

    def test_a_judge_error_is_not_graded_and_the_others_continue(self):
        with self.failing("judge", ServiceError(502, "The evaluation model returned an invalid reply.")):
            report = self.evaluate()
        assert (report["status"], report["passed"], report["failed"], report["not_graded"]) == ("completed", 2, 0, 1)
        result = self.result(report["id"], self.questions[1]["id"])
        assert (result["verdict"], result["summary"]) == ("not_graded", "The evaluation model returned an invalid reply.")
        assert result["tested"]["answer"] == "30 days. [1]"

    def test_a_question_without_an_answer_is_not_graded(self):
        with self.failing("evaluate", APITimeoutError(REQUEST)):
            report = self.evaluate()
        result = self.result(report["id"], self.questions[1]["id"])
        assert (report["passed"], result["verdict"], result["tested"]) == (2, "not_graded", None)
        assert "timed out" in result["summary"]

    def test_an_outage_stops_the_job_and_a_retry_asks_only_the_rest(self):
        for name, error, words in (("judge", provider_error(401), "rejected the API key"),
                                   ("evaluate", provider_error(402), "insufficient credits"),
                                   ("evaluate", APIConnectionError(request=REQUEST), "Could not reach"),
                                   ("judge", provider_error(503), "request failed")):
            with self.subTest(words):
                started = self.start()
                with self.failing(name, error):
                    self.work()
                job, report = self.job(started), self.report(started)
                assert (job["status"], job["completed"], report["status"], report["passed"]) == ("failed", 1, "failed", 1)
                assert words in job["error"] and "secret" not in job["error"]

                assert self.retry(started).json()["status"] == "queued"
                self.provider.requests.clear()
                self.work()
                job, report = self.job(started), self.report(started)
                assert (job["status"], job["completed"], job["attempts"]) == ("completed", 3, 2)
                assert (report["status"], report["passed"], self.judged()) == ("completed", 3, 2)

    def test_a_worker_killed_between_two_questions_repeats_none(self):
        class Killed(BaseException):
            pass

        started = self.start()
        with self.failing("evaluate", Killed()), pytest.raises(Killed):
            self.work()
        assert self.job(started)["status"] == "running"
        self.service.recover(self.org_id)
        assert (self.job(started)["status"], self.report(started)["status"]) == ("failed", "failed")
        self.provider.requests.clear()
        self.retry(started).raise_for_status()
        self.work()
        assert (self.report(started)["passed"], self.judged()) == (3, 2)

    def test_a_shutdown_stops_between_questions(self):
        judge = self.service.model.judge

        def stop(*arguments):
            self.service.stop_event.set()
            return judge(*arguments)

        started = self.start()
        with patch.object(self.service.model, "judge", side_effect=stop):
            self.work()
        self.service.stop_event.clear()
        assert (self.job(started)["status"], self.report(started)["passed"]) == ("failed", 1)

    def stopped(self):
        started = self.start()
        with self.failing("judge", provider_error(401)):
            self.work()
        return started

    def test_a_changed_draft_refuses_the_retry(self):
        started = self.stopped()
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        refused = self.retry(started)
        assert (refused.status_code, refused.json()["detail"]) == (
            409, "The Draft changed since this evaluation started. Start a new one.")
        assert (self.job(started)["status"], self.report(started)["passed"]) == ("failed", 1)

    def test_changed_grading_refuses_the_retry(self):
        started = self.stopped()
        with patch("app.services.evaluation_service.JUDGE", "Another way to judge."):
            assert self.retry(started).status_code == 409

    def test_only_a_failed_job_is_retried_and_a_job_is_claimed_once(self):
        started = self.start()
        assert self.retry(started).status_code == 409
        assert self.publish.call_args.args[2] == started["job_id"]
        assert self.repo.claim(self.org_id, started["job_id"])["attempts"] == 1
        assert self.repo.claim(self.org_id, started["job_id"]) is None

    def test_an_unreachable_queue_is_visible_and_the_job_can_be_sent_again(self):
        self.publish.side_effect = OperationalError("internal Redis connection information")
        started = self.start()
        job = self.job(started)
        assert (job["status"], self.report(started)["status"]) == ("failed", "failed")
        assert "internal" not in job["error"]
        self.publish.side_effect = None
        assert self.retry(started).json()["status"] == "queued"

    def test_recovery_survives_a_job_without_its_run(self):
        with self.repo.write() as session:
            session.add(EvaluationJob(id="orphan", org_id=self.org_id, kind="evaluate", target_id="gone", title="Draft",
                                      status="running", completed=0, total=1, attempts=1, created_at="t"))
        self.service.recover(self.org_id)
        assert self.repo.job(self.org_id, "orphan")["status"] == "failed"

    def test_the_job_list_keeps_active_jobs_beside_the_latest_finished_one(self):
        first, second, running, queued = (self.start() for _ in range(4))
        for started in (first, second):
            self.service.execute(self.org_id, started["job_id"])
        self.repo.claim(self.org_id, running["job_id"])
        jobs = self.client.get(f"{self.base}/jobs", params={"history_limit": 1}).json()
        assert [(job["id"], job["status"]) for job in jobs] == [
            (running["job_id"], "running"), (queued["job_id"], "queued"), (second["job_id"], "completed")]
        assert all(job["title"] == "Draft" and "org_id" not in job and "details" not in job for job in jobs)


class IsolationTests(EvaluationHarness):
    def test_another_organization_reaches_nothing(self):
        question = self.add()
        report = self.evaluate()
        job, = self.client.get(f"{self.base}/jobs", params={"history_limit": 1}).json()
        other = self.create_org("Globex")
        url = f"{self.base_of(other)}/evaluations"
        body = {"question": "Stolen?", "good_answer": "Yes.", "status": "approved"}

        assert self.client.get(f"{url}/questions").json() == {"items": [], "total": 0, "counts": {"pending": 0, "approved": 0}}
        assert self.client.get(f"{url}/runs").json() == []
        for method, path, options in (
                ("patch", f"/questions/{question['id']}", {"json": body}), ("delete", f"/questions/{question['id']}", {}),
                ("get", f"/runs/{report['id']}", {}), ("delete", f"/runs/{report['id']}", {}),
                ("get", f"/runs/{report['id']}/results", {}), ("get", f"/runs/{report['id']}/results/{question['id']}", {}),
                ("get", f"/jobs/{job['id']}", {})):
            with self.subTest(method=method, path=path):
                assert getattr(self.client, method)(url + path, **options).status_code == 404
        assert self.client.post(f"{self.base_of(other)}/jobs/{job['id']}/retry").status_code == 404

        # A question of the other organization never enters this one's run.
        self.client.post(f"{url}/questions", json=body).raise_for_status()
        assert self.client.get(f"{self.url}/questions").json()["items"] == [question]
        assert self.evaluate()["total"] == 1
        assert self.client.get(f"{self.url}/runs/{report['id']}").json() == report


class SettingsTests(EvaluationHarness):
    def test_one_model_is_chosen_from_providers_that_support_evaluations(self):
        path = f"{self.url}/settings"
        assert self.client.get(path).json() == {"provider": "openrouter", "model": PROVIDERS["openrouter"].default_model}
        choice = {"provider": "openrouter", "model": "acme/judge"}
        assert self.client.patch(path, json=choice).json() == choice
        assert self.client.get(path).json() == choice
        for body in ({"provider": "anthropic", "model": "anthropic/claude-haiku-5-5"}, {"provider": "openrouter", "model": "nospace"},
                     {"provider": "openrouter"}, {**choice, "timeout": 10}):
            assert self.client.patch(path, json=body).status_code == 422
        without_key = self.client.patch(path, json={"provider": "openai", "model": "openai/gpt-5-mini"})
        assert without_key.status_code == 503
        assert self.client.get(path).json() == choice


class ErrorMessageTests(unittest.TestCase):
    def test_a_wrapped_provider_error_is_described_by_its_cause(self):
        try:
            try:
                raise provider_error(429)
            except APIStatusError as inner:
                raise RuntimeError("library wrapper with private text") from inner
        except RuntimeError as wrapped:
            assert "rate limited" in safe_error_message(wrapped)
            assert "private" not in safe_error_message(wrapped)
            assert is_outage(wrapped)

    def test_an_unknown_error_gets_a_generic_message_without_its_text(self):
        message = safe_error_message(ValueError("private text"))
        assert "ValueError" not in message and "private" not in message
        assert "try again" in message

    def test_only_what_would_hit_every_question_is_an_outage(self):
        for error in (provider_error(400), APITimeoutError(REQUEST), ServiceError(502, "Invalid reply."), ValueError()):
            assert not is_outage(error)
