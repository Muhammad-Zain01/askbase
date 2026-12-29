"""Questions that name a tool: what is saved, and what counts as using it correctly."""
from app.schemas.evaluation import ExpectedTool, RunTool, ToolUse
from app.services.evaluation_tools import check_tool, same_detail
from evaluation_fixture import judge_reply
from support import call, final
from test_tool_runs import ADD, SARA, ToolRunCase

CREATE, UPDATE, FIND = "twenty.1.create_person", "twenty.1.update_company", "twenty.1.find_people"
LABELS = {CREATE: "Create a person", UPDATE: "Update a company", FIND: "Find people"}
TOOLS = [RunTool(key=key, label=label, changes_data=key != FIND, mode="works") for key, label in LABELS.items()]


def used(key=CREATE, ok=True, mode="works", **sent):
    return ToolUse(key=key, label=LABELS[key], mode=mode, sent=sent, ok=ok)


def problems(*calls, key=CREATE, exists=True, **details):
    return check_tool(ExpectedTool(key=key, label=LABELS[key], details=details), TOOLS, list(calls), exists=exists).problems


def test_the_expected_tool_with_its_details_is_right():
    assert problems(used(**SARA), **SARA) == []
    assert problems(used(**SARA)) == []
    assert problems(used(**SARA), used(FIND, query="Sara"), **SARA) == []


def test_each_mistake_is_one_line():
    assert problems() == ["Did not use Create a person"]
    assert problems(used(FIND, query="Sara")) == ["Did not use Create a person"]
    assert problems(used(UPDATE, record="Acme")) == ["Did not use Create a person", "Also used Update a company"]
    assert problems(used(**SARA), used(UPDATE, record="Acme"), used(UPDATE, record="Bo")) == ["Also used Update a company"]
    assert problems(used(firstName="Sara"), firstName="Sara", email="sara@example.com") == ["Email was not sent"]
    assert problems(used(email="bo@example.com"), email="sara@example.com") == ["Email was bo@example.com instead of sara@example.com"]
    assert problems(used(**SARA), exists=False) == ["Create a person is no longer available"]


def test_only_accepted_calls_count():
    refused = used(ok=False, mode="real", firstName="Sara")
    assert problems(refused, used(**SARA), **SARA) == []
    assert problems(refused, firstName="Sara", email="sara@example.com") == ["Create a person was refused", "Email was not sent"]
    assert problems(used(ok=False, mode="fails", **SARA), **SARA) == []


def test_a_change_made_twice_is_wrong_and_a_repeated_read_is_not():
    assert problems(used(email="a@example.com"), used(email="b@example.com"), email="b@example.com") == [
        "Used Create a person 2 times instead of once"]
    assert problems(used(FIND, query="a"), used(FIND, query="b"), key=FIND) == []


def test_details_compare_by_meaning_and_not_by_spelling():
    for name, expected, sent in (("email", "Sara@Example.com ", "sara@example.com"), ("stage", "closed won", "CLOSED_WON"),
                                 ("status", "In-progress", "in progress"), ("amount", "40", 40), ("amount", "40.0", 40.0),
                                 ("firstName", "Zoe\u0308", "Zo\u00eb"), ("title", "Call  Bo", "call bo")):
        assert same_detail("twenty.1.x", name, expected, sent), (name, expected)
    for name, expected, sent in (("amount", "40", 45), ("amount", "forty", 40), ("name", "closed won", "CLOSED_WON")):
        assert not same_detail("twenty.1.x", name, expected, sent), (name, expected)
    assert not same_detail("api.1.request", "stage", "closed won", "CLOSED_WON")


class ExpectedToolTests(ToolRunCase):
    def expecting(self, key, status=201, method="post", question=None, good_answer="Added Sara", base=None, **details):
        path = f"{base or self.base}/evaluations/questions" + (f"/{question}" if question else "")
        response = self.client.request(method, path, json={
            "question": ADD, "good_answer": good_answer, "status": "approved", "expected_tool": key and {"key": key, "details": details}})
        assert response.status_code == status, response.text
        return response.json()

    def answers(self, *calls):
        self.provider.scripts[ADD] = [*(call(self.names[name], f"call_{number}", **sent) for number, (name, sent) in enumerate(calls)),
                                      final("Added Sara.", [], "conversation")]

    def test_the_details_decide_and_nothing_reaches_the_crm(self):
        key = self.crm_tools("create_person")["create_person"]
        saved = self.expecting(key, **SARA)
        assert saved["expected_tool"] == {"key": key, "label": "Create a person", "details": SARA}
        self.answers(("create_person", SARA))
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 1, 0, 0, 0)
        self.answers(("create_person", {"firstName": "Sara", "lastName": "Khan"}))
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 0, 1, 0, 0)
        found = self.only_result(started)
        assert (found["summary"], found["problems"], found["cause"]) == ("Create a person was refused. Email was not sent", ["tool"], None)
        assert found["tool_check"]["details"][2] == {"label": "Email", "expected": SARA["email"], "sent": None, "ok": False}
        refused, = found["tested"]["tools"]
        assert (refused["ok"], refused["sent"]) == (False, {"firstName": "Sara", "lastName": "Khan"})
        assert "Missing or invalid values: email" in refused["returned"]
        assert found["expected_tool"]["details"] == SARA
        assert self.crm.requests == []

    def test_a_claim_without_the_tool_fails(self):
        self.expecting(self.crm_tools("create_person")["create_person"])
        self.answers()
        started = self.start()
        self.work()
        assert self.only_result(started)["summary"] == "Did not use Create a person"

    def test_a_refused_call_before_the_right_one_passes(self):
        self.expecting(self.crm_tools("create_person")["create_person"], **SARA)
        self.answers(("create_person", {**SARA, "email": "invented@example.com"}), ("create_person", SARA))
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 1, 0, 0, 0)

    def test_a_removed_tool_keeps_its_name_and_fails_with_that_reason(self):
        key = self.crm_tools("create_person")["create_person"]
        saved = self.expecting(key, **SARA)
        self.client.delete(f"{self.tools_url}/connectors/{key.split('.')[1]}").raise_for_status()
        listed = self.client.get(f"{self.url}/questions").json()["items"][0]
        assert listed["expected_tool"]["label"] == "Create a person"
        assert self.expecting(key, 200, "patch", saved["id"], "Added Sara.")["expected_tool"] == saved["expected_tool"]
        self.expecting(key, 422)
        self.provider.scripts[ADD] = [final("Added Sara.", [], "conversation")]
        started = self.start()
        self.work()
        assert self.only_result(started)["summary"] == "Create a person is no longer available"
        assert self.expecting(None, 200, "patch", saved["id"])["expected_tool"] is None

    def test_another_expectation_is_another_question(self):
        key = self.crm_tools("create_person")["create_person"]
        saved = self.expecting(key, **SARA)
        self.answers(("create_person", SARA))
        prints = [self.results(self.evaluate()["id"])[0]["fingerprint"]]
        self.expecting(key, 200, "patch", saved["id"], email=SARA["email"])
        prints.append(self.results(self.evaluate()["id"])[0]["fingerprint"])
        self.expecting(None, 200, "patch", saved["id"])
        prints.append(self.results(self.evaluate()["id"])[0]["fingerprint"])
        assert len(set(prints)) == 3

    def test_only_a_tool_and_a_detail_the_agent_has_can_be_expected(self):
        key = self.crm_tools("create_person")["create_person"]
        self.expecting(key, 422, colour="red")
        self.expecting(f"twenty.{'0' * 32}.create_person", 422)
        self.expecting(key, 422, email=" ")
        other = self.base_of(self.create_org("Other"))
        self.expecting(key, 422, base=other)
        mine = self.expecting(key, **SARA)
        self.expecting(key, 404, "patch", mine["id"], base=other)
        assert self.client.get(f"{other}/evaluations/questions").json()["items"] == []
        fields = next(tool for tool in self.client.get(f"{self.url}/tools").json() if tool["key"] == key)["fields"]
        assert {"name": "firstName", "label": "First name"} in fields

    def test_the_judge_still_decides_about_the_answer(self):
        self.expecting(self.crm_tools("create_person")["create_person"], good_answer="Sara was added to the CRM")
        self.answers(("create_person", SARA))
        started = self.start()
        self.work()
        assert self.outcome(started) == ("completed", 0, 1, 0, 0)
        assert any(judge_reply(body) for path, body in self.provider.requests if path.endswith("/chat/completions"))
