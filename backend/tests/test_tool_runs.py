"""Evaluations that use the agent's own tools: what they bind, how they fail, stop and continue."""
from datetime import UTC, datetime, timedelta
from threading import Event, Thread
from unittest.mock import patch

import httpx
import pytest

from app.core.errors import ServiceError
from app.core.target import Target
from app.tools.practice import TEST_LIMIT
from evaluation_fixture import EvaluationHarness
from support import call, chat_result, final
from test_practice import KEY, PracticeCase

ADD = "Add Sara Khan, sara@example.com"
SARA = {"firstName": "Sara", "lastName": "Khan", "email": "sara@example.com"}
ANN = "Who is Ann?"
DOWN = httpx.Response(503)


class Killed(BaseException):
    """The worker process ends here."""


class ToolRunCase(EvaluationHarness, PracticeCase):
    def setUp(self):
        super().setUp()
        with self.database() as db:
            db.execute("delete from evaluation_runs")  # The practice tests need one. These make their own.

    def crm_tools(self, *names):
        item = self.connect()
        self.turn_on(*names)
        self.crm.requests.clear()
        return {name: f"twenty.{item['id']}.{name}" for name in names}

    def adds(self):
        """The agent adds a person and says so."""
        self.provider.scripts[ADD] = [call(self.names["create_person"], **SARA), final("Added Sara.", [], "conversation")]
        self.add(ADD, "Added Sara")

    def finds(self, question=ANN):
        self.provider.scripts[question] = [call(self.names["find_people"], query="Ann"), final("Ann is an engineer. [1]", [1])]
        self.add(question, "Ann is an engineer")

    def switch(self, name, enabled):
        item = self.view()
        self.client.patch(f"{self.tools_url}/connectors/{item['id']}", json={
            "name": name, "revision": item["revision"], "enabled": enabled}).raise_for_status()

    def bound(self, question):
        """The tools the agent was given when it was asked this."""
        body = next(body for path, body in reversed(self.provider.requests) if path.endswith("/chat/completions")
                    and body.get("messages", [{}])[-1].get("content") == question)
        return {tool["function"]["name"] for tool in body.get("tools", [])}, body["messages"][0]["content"]

    def outcome(self, started):
        report = self.report(started)
        return report["status"], report["passed"], report["failed"], report["not_graded"], report["ask_again"]

    def reasons(self, started):
        """Why each question without a grade has none."""
        return [self.result(started["run_id"], line["question_id"])["summary"]
                for line in self.results(started["run_id"]) if line["verdict"] == "not_graded"]

    def only_result(self, started):
        line, = self.results(started["run_id"])
        return self.result(started["run_id"], line["question_id"])


class BindingTests(ToolRunCase):
    def test_a_version_without_knowledge_is_tested_without_it(self):
        key = self.crm_tools("create_person")["create_person"]
        self.make("Actions", {"knowledge": False, "web": [], "operations": [{"connector_id": key.split(".")[1], "name": "create_person"}]})
        self.adds()
        with patch.object(self.services.agent.retrieval, "search") as search:
            report = self.evaluate("v1")
        search.assert_not_called()
        assert (report["status"], report["passed"]) == ("completed", 1)
        tools, prompt = self.bound(ADD)
        assert tools == {self.names["create_person"]} and "retrieve_knowledge" not in prompt
        config = self.repo.saved_run(self.org_id, report["id"])["config"]
        assert [(tool["key"], tool["mode"]) for tool in config["tools"]] == [(key, "works")]
        assert self.crm.requests == []

    def test_an_empty_draft_with_a_tool_is_tested_and_continues(self):
        self.crm_tools("create_person")
        document, = self.client.get(f"{self.base}/documents").json()
        self.client.delete(f"{self.base}/documents/{document['id']}").raise_for_status()
        self.adds()
        assert self.evaluate()["passed"] == 1
        started = self.start()
        with patch.object(self.service.model, "judge", side_effect=ServiceError(503, "Down.")):
            self.work()
        assert self.report(started)["status"] == "failed"
        # The change was only practised, so the question is asked again.
        self.retry(started).raise_for_status()
        self.work()
        assert self.outcome(started) == ("completed", 1, 0, 0, 0)

    def test_member_tools_are_tested_in_the_draft_only(self):
        keys = self.crm_tools("find_people", "create_person")
        self.make("CRM", {"knowledge": True, "web": [], "operations": [
            {"connector_id": keys["create_person"].split(".")[1], "name": name} for name in ("find_people", "create_person")]})
        self.add("Hello", "Hello")
        self.evaluate("v1")
        assert self.bound("Hello")[0] == {"retrieve_knowledge", self.names["create_person"]}
        self.evaluate()
        assert self.bound("Hello")[0] == {"retrieve_knowledge", self.names["find_people"], self.names["create_person"]}
        listed = {target: {tool["key"] for tool in self.client.get(self.url + "/tools", params={"target": target}).json()}
                  for target in ("draft", "v1")}
        assert listed == {"draft": {"knowledge", *keys.values()}, "v1": {"knowledge", keys["create_person"]}}

    def test_a_run_changes_neither_the_draft_nor_the_version(self):
        keys = self.crm_tools("create_person")
        self.make("CRM", {"knowledge": True, "web": [], "operations": [
            {"connector_id": keys["create_person"].split(".")[1], "name": "create_person"}]})
        self.adds()

        def state():
            with self.database() as db:
                rows = {table: db.execute(f"select * from {table} where org_id = %s order by 1, 2", (self.org_id,)).fetchall()
                        for table in ("versions", "documents", "assistants", "draft_connectors")}
            return rows, self.collections(), self.services.agent.retrieval.draft_hash(self.org_id)

        before = state()
        for target in ("draft", "v1"):
            self.evaluate(target)
        assert state() == before


class FailureTests(ToolRunCase):
    def test_a_reply_about_a_practised_failure_is_graded(self):
        self.choose(self.crm_tools("create_person")["create_person"], "fails")
        self.provider.scripts[ADD] = [call(self.names["create_person"], **SARA), final("I could not add Sara.", [], "conversation")]
        self.add(ADD, "I could not add Sara")
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 1, 0, 0, 0)
        tool, = self.only_result(started)["tested"]["tools"]
        assert (tool["label"], tool["mode"], tool["ok"], tool["sent"]) == ("Create a person", "fails", False, SARA)
        assert self.crm.requests == []

    def test_a_question_that_met_an_outage_is_asked_again_by_continue(self):
        self.crm_tools("find_people")
        self.finds()
        self.add("Hello", "Hello")
        self.crm.fail = [DOWN]
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 1, 0, 1, 1)
        reasons = self.reasons(started)
        assert len(reasons) == 1 and reasons[0].startswith("Find people did not work")
        self.retry(started).raise_for_status()
        assert (self.job(started)["completed"], self.job(started)["total"], self.job(started)["status"]) == (1, 2, "queued")
        self.work()
        assert self.outcome(started) == ("completed", 2, 0, 0, 0)
        assert (self.job(started)["completed"], len(self.results(started["run_id"]))) == (2, 2)
        assert self.retry(started).status_code == 409

    def test_a_key_that_stopped_working_is_an_outage_and_a_refused_value_is_not(self):
        self.crm_tools("find_people")
        self.finds()
        for status, expected in ((401, (0, 0, 1, 1)), (400, (0, 1, 0, 0))):
            with self.subTest(status):
                self.provider.scripts[ANN][1] = final("I could not look that up.", [], "conversation")
                self.crm.fail = [httpx.Response(status)]
                started = self.start()
                self.work()
                assert self.outcome(started) == ("completed", *expected)

    def test_three_outages_in_a_row_stop_the_run(self):
        self.crm_tools("find_people")
        for number in range(5):
            self.finds(f"Who is Ann {number}?")
        self.crm.fail = [DOWN] * 3
        started = self.start()
        self.work()
        assert self.outcome(started) == ("failed", 0, 0, 3, 3)
        assert "Continue when it works again" in self.job(started)["error"]
        self.retry(started).raise_for_status()
        self.work()
        assert self.outcome(started) == ("completed", 5, 0, 0, 0)

    def test_an_outage_of_another_organization_cannot_be_continued_here(self):
        self.crm_tools("find_people")
        self.finds()
        self.crm.fail = [DOWN]
        started = self.start()
        self.work()
        other = self.base_of(self.create_org("Other"))
        assert self.client.post(f"{other}/jobs/{started['job_id']}/retry").status_code == 404
        assert self.outcome(started)[4] == 1


class ContinueTests(ToolRunCase):
    def stop(self, started):
        with patch.object(self.service.model, "judge", side_effect=ServiceError(503, "Down.")):
            self.work()
        assert self.report(started)["status"] == "failed"

    def test_a_run_with_web_tools_continues_after_midnight(self):
        self.web_tools()
        self.add("Hello", "Hello")
        self.add("Hi", "Hello")
        started = self.start()
        self.stop(started)
        tomorrow = datetime.now(UTC) + timedelta(days=1)
        with patch("app.tools.runtime.datetime") as clock:
            clock.now.return_value = tomorrow
            self.retry(started).raise_for_status()
            self.work()
        assert self.outcome(started) == ("completed", 2, 0, 0, 0)
        assert f"Today is {tomorrow.date()}" in self.bound("Hi")[1]

    def test_another_web_limit_stops_it(self):
        self.web_tools(limit=2)
        self.add("Hello", "Hello")
        started = self.start()
        self.stop(started)
        self.client.patch(self.tools_url, json={"web_call_limit": 4}).raise_for_status()
        refused = self.retry(started)
        assert refused.status_code == 409 and "tools or their test settings changed" in refused.json()["detail"]

    def test_a_worker_killed_after_a_real_change_never_repeats_it(self):
        self.choose(self.crm_tools("create_person")["create_person"], "real", confirmed=True)
        self.adds()
        self.add("Hello", "Hello")
        started = self.start()
        with patch.object(self.service.model, "judge", side_effect=Killed), pytest.raises(Killed):
            self.work()
        assert len(self.crm.writes) == 1
        assert self.job(started)["status"] == "running"
        self.service.recover(self.org_id)
        self.retry(started).raise_for_status()
        self.work()
        assert len(self.crm.writes) == 1
        assert self.outcome(started) == ("completed", 1, 0, 1, 0)
        reason, = self.reasons(started)
        assert "real change may have been made" in reason and "not repeated" in reason
        assert self.retry(started).status_code == 409

    def test_a_real_change_without_an_answer_is_not_asked_again(self):
        self.choose(self.crm_tools("create_person")["create_person"], "real", confirmed=True)
        self.adds()
        self.crm.fail = [httpx.ReadError("the answer was lost")]
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 0, 0, 1, 0)
        assert "not repeated" in self.only_result(started)["summary"]

    def test_a_change_to_the_tools_stops_the_run_before_the_next_question(self):
        key = self.crm_tools("create_person")["create_person"]
        for question in ("Hello", "Hi", "Thanks"):
            self.add(question, "Hello")
        judge = self.service.model.judge
        changes = {"switched off": lambda: self.switch("create_person", False), "another mode": lambda: self.choose(key, "fails")}
        for name, change in changes.items():
            with self.subTest(name):
                started = self.start()

                def once(*args):
                    if not self.results(started["run_id"]):
                        change()
                    return judge(*args)

                with patch.object(self.service.model, "judge", side_effect=once):
                    self.work()
                assert self.outcome(started)[:2] == ("failed", 1)
                assert "tools or their test settings changed" in self.job(started)["error"]
                assert self.retry(started).status_code == 409
                self.switch("create_person", True)

    def test_a_tool_changed_while_it_is_asked_leaves_no_result(self):
        key = self.crm_tools("create_person")["create_person"]
        self.adds()
        started = self.start()
        bind = self.service.agent.evaluate

        def changed(*args, **kwargs):
            self.choose(key, "real", confirmed=True)
            return bind(*args, **kwargs)

        with patch.object(self.service.agent, "evaluate", side_effect=changed):
            self.work()
        assert self.crm.requests == [] and self.results(started["run_id"]) == []
        assert "tools or their test settings changed" in self.job(started)["error"]


class LimitTests(ToolRunCase):
    def test_a_test_at_its_limit_leaves_visitors_alone_and_waits(self):
        self.crm_tools("find_people")
        self.finds()
        limiter = self.services.tools.limiter
        with pytest.raises(ServiceError, match="Too many"):
            for _ in range(limiter.limit + 1):
                limiter.hit(TEST_LIMIT, self.org_id)
        answered = chat_result(self.client.post(self.base + "/chat", json={"question": ANN}))
        assert answered["answer"] == "Ann is an engineer. [1]"
        started, waited = self.start(), Event()
        stop = self.service.stop_event

        def wait(seconds):
            waited.set()
            return Event.wait(stop, seconds)

        self.addCleanup(stop.clear)
        with patch.object(stop, "wait", side_effect=wait):
            worker = Thread(target=self.work)
            worker.start()
            assert waited.wait(20)
            assert self.results(started["run_id"]) == []
            limiter.redis.delete(f"askbase:rate:{TEST_LIMIT}:{self.org_id}")
            worker.join(30)
        assert self.outcome(started) == ("completed", 1, 0, 0, 0)

    def test_practice_counts_under_no_limit(self):
        self.crm_tools("create_person")
        self.adds()
        with patch.object(self.services.tools.limiter, "hit", side_effect=AssertionError("counted")):
            assert self.evaluate()["passed"] == 1

    def test_another_organization_has_its_own_room(self):
        limiter = self.services.tools.limiter
        for _ in range(limiter.limit):
            limiter.hit(TEST_LIMIT, self.org_id)
        self.services.tools.wait_for_room("another", Event())


class RealTests(ToolRunCase):
    def test_only_a_person_starts_a_run_that_changes_real_data(self):
        key = self.crm_tools("create_person", "find_people")["create_person"]
        self.adds()
        self.service.create_run(self.org_id, Target.draft(), by_agent=True)
        self.choose(key, "real", confirmed=True)
        with pytest.raises(ServiceError, match="Create a person is on Real"):
            self.service.create_run(self.org_id, Target.draft(), by_agent=True)
        listed = self.client.get(self.url + "/tools", params={"target": "draft"}).json()
        assert [tool["label"] for tool in listed if tool["changes_data"] and tool["mode"] == "real"] == ["Create a person"]
        assert KEY not in str(listed)
        self.work()  # Queued before the setting changed.
        assert self.crm.writes == []
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 1, 0, 0, 0) and len(self.crm.writes) == 1

    def test_the_tools_of_another_organization_are_not_shown(self):
        self.crm_tools("create_person")
        self.make("CRM")
        other = self.base_of(self.create_org("Other"))
        assert [tool["key"] for tool in self.client.get(other + "/evaluations/tools", params={"target": "draft"}).json()] == ["knowledge"]
        assert self.client.get(other + "/evaluations/tools", params={"target": "v1"}).status_code == 404
