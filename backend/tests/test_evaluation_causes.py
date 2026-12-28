"""The likely cause of a failed answer, found with real search. The model is local and compares text."""
from unittest.mock import patch

from app.core.errors import ServiceError
from app.services.evaluation_prompts import READ_PASSAGES
from evaluation_fixture import QUESTION, EvaluationHarness, asked_of

GOOD = "Returns are accepted within 30 days."
OTHER = "Returns are accepted within 14 days."


class CauseTests(EvaluationHarness):
    def setUp(self):
        super().setUp()
        self.documents = {"policy.md": self.document("policy.md")}

    def document(self, name):
        return next(item["id"] for item in self.client.get(f"{self.base}/documents").json() if item["filename"] == name)

    def put(self, name, text):
        assert self.upload(name, text.encode()).status_code == 202
        self.documents[name] = self.document(name)

    def remove(self, name):
        assert self.client.delete(f"{self.base}/documents/{self.documents.pop(name)}").status_code in (200, 204)

    def answers(self, question, answer):
        """The assistant searches, then answers this whatever it found."""
        from support import call, final
        self.provider.scripts[question] = [call("retrieve_knowledge", query=question), final(f"{answer} [1]", [1])]

    def cause(self):
        """The cause of the one failed question, and what is shown behind it."""
        report = self.evaluate()
        assert (report["failed"], report["not_graded"]) == (1, 0), report
        result = self.result(report["id"], self.question["id"])
        assert self.results(report["id"])[0]["cause"] == result["cause"]
        return result["cause"], sorted((passage["text"], passage["agrees"]) for passage in result["cause_passages"])

    def readings(self):
        return [asked for path, body in self.provider.requests if path.endswith("/chat/completions")
                and (asked := asked_of(body, READ_PASSAGES))]

    def test_the_documents_are_wrong_then_disagree_then_say_nothing(self):
        self.answers(QUESTION, "14 days.")
        self.question = self.add(good_answer=GOOD)
        self.put("old.md", OTHER)
        self.remove("policy.md")
        assert self.cause() == ("wrong", [(OTHER, False)])
        self.put("new.md", GOOD)
        assert self.cause() == ("conflict", [(OTHER, False), (GOOD, True)])
        self.remove("old.md")
        self.remove("new.md")
        self.put("shipping.md", "Shipping costs 5 dollars.")
        assert self.cause() == ("missing", [])

    def test_a_passage_the_search_did_not_give_the_assistant(self):
        self.put("contact.md", f"Contact us. {QUESTION} {QUESTION}")
        assert self.client.patch(f"{self.base}/assistant", json={"top_k": 1}).status_code == 200
        self.answers(QUESTION, "Ask us.")
        self.question = self.add(good_answer=GOOD)
        assert self.cause() == ("search", [(GOOD, True)])

    def test_the_assistant_had_the_passage_and_answered_wrong(self):
        self.answers(QUESTION, "90 days.")
        self.question = self.add(good_answer=GOOD)
        assert self.cause() == ("answer", [(GOOD, True)])
        asked, = self.readings()
        assert [passage["text"] for passage in asked["passages"]] == [GOOD]  # Found twice, read once.

    def test_passages_keep_the_numbers_the_answer_cites(self):
        self.put("old.md", OTHER)
        self.answers(QUESTION, "90 days.")
        self.question = self.add(good_answer=GOOD)
        real = self.service.agent.evaluate

        def leaves_out_the_first(*arguments, **options):
            """As when the first passage was too long for what is left of the turn's budget."""
            tested = real(*arguments, **options)
            return tested.model_copy(update={"passages": tested.passages[1:]})

        with patch.object(self.service.agent, "evaluate", side_effect=leaves_out_the_first):
            report = self.evaluate()
        result = self.result(report["id"], self.question["id"])
        read, = result["tested"]["passages"]
        assert read["id"] == 2
        assert {passage["text"]: passage["id"] for passage in result["cause_passages"]} == {
            read["text"]: 2, (GOOD if read["text"] == OTHER else OTHER): 3}

    def test_an_answer_without_a_search_needs_no_model_to_explain(self):
        self.question = self.add("Hello", "We open at nine.")
        assert self.cause() == ("answer", [])
        assert self.readings() == []

    def test_a_passed_answer_or_an_invented_one_has_no_cause_and_costs_no_call(self):
        self.answers("Do you sell cars?", "Yes.")
        passed = self.add()
        invented = self.add("Do you sell cars?", None, expects="not_covered")
        report = self.evaluate()
        assert (report["passed"], report["failed"]) == (1, 1)
        for question in (passed, invented):
            result = self.result(report["id"], question["id"])
            assert (result["cause"], result["cause_passages"]) == (None, [])
        assert self.readings() == []

    def test_a_failed_answer_stays_failed_when_its_cause_cannot_be_found(self):
        self.answers(QUESTION, "90 days.")
        self.question = self.add(good_answer=GOOD)
        with patch.object(self.service.model, "read_passages", side_effect=ServiceError(502, "Invalid reply.")):
            assert self.cause() == (None, [])
        assert self.judged() == 1
