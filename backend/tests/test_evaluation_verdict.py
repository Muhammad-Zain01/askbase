"""When an answer passes, what the report says about it, and when documents explain a failure."""
import json

from app.agent_access.read_tools import answer_line
from app.schemas.evaluation import Result, ToolCheck
from app.services.agent_service import NO_ANSWER
from app.services.evaluation_prompts import Judgement
from app.services.evaluation_verdict import DOCUMENTS_DISAGREE, REPLACED, TOOLS_DISAGREE, grade
from evaluation_fixture import QUESTION, EvaluationHarness, judge_reply, judgement
from judge_examples import EXAMPLES, PARKING, PRICE, answered
from support import call, final
from test_tool_runs import ADD, SARA, ToolRunCase


def graded(asked=PRICE, answer=None, check=None, unexpected=(), **found):
    return grade(asked, answer or answered("$40"), Judgement(**judgement(**found)), check or ToolCheck(), unexpected)


def outcome(*arguments, **options):
    result = graded(*arguments, **options)
    return result.verdict, result.problems, result.summary


def test_the_lists_decide():
    assert outcome(right=["$40"]) == ("passed", [], "")
    assert outcome(missed=["Cancel any time"], summary="Left it out.") == ("failed", ["missed"], "Left it out")
    assert outcome(missed=["a"], wrong=["b"], summary="Both") == ("failed", ["missed", "wrong"], "Both")
    passed = graded(right=["$40"], made_up=["Free trial"])
    assert (passed.verdict, passed.gap.made_up, passed.gap.missed, passed.gap.wrong) == ("passed", ["Free trial"], [], [])


def test_the_tool_comes_first_in_what_happened():
    check = ToolCheck(problems=["Email was not sent"])
    assert outcome(check=check) == ("failed", ["tool"], "Email was not sent")
    assert outcome(check=check, wrong=["b"], summary="Said b") == ("failed", ["wrong", "tool"], "Email was not sent. Said b")


def test_a_replaced_reply_fails_unless_it_was_an_expected_honest_one():
    reply = answered("Anything", replaced=True)
    assert outcome(PRICE, reply, right=["$40"]) == ("failed", ["replaced"], REPLACED)
    assert outcome(PARKING, reply, right=["Says it does not know"]) == ("passed", [], "")
    assert outcome(PARKING, reply, made_up=["20 spaces"], summary="Made up 20 spaces") == ("failed", ["replaced"], "Made up 20 spaces")
    assert outcome(PARKING, reply, wrong=["5 euros"], summary="Made up a price") == ("failed", ["wrong", "replaced"], "Made up a price")


def test_warnings_do_not_fail_an_answer():
    assert graded(sources_disagree=True).warnings == [TOOLS_DISAGREE]
    result = graded(answer=answered("$40", "$35"), sources_disagree=True, unexpected=["Create a person"])
    assert (result.verdict, result.warnings) == (
        "passed", ["It used Create a person, which changes data. The question does not expect that.", DOCUMENTS_DISAGREE])


def test_the_labelled_examples_are_thirty_different_ones():
    assert len(EXAMPLES) == len({example.name for example in EXAMPLES}) == 30
    assert all(example.verdict == "failed" for example in EXAMPLES if example.wrong_number)


class ReplacedTests(EvaluationHarness):
    def ask(self, answer, *, question="Is there parking?", good_answer=None, expects="not_covered", kind="answer"):
        """An answer that names no source, so customers never see it."""
        self.provider.scripts[question] = [final(answer, [], kind)]
        asked = self.add(question, good_answer, expects=expects)
        return self.result(self.evaluate()["id"], asked["id"])

    def judging(self, **found):
        """The judge says this about every answer."""
        real = self.provider.structured
        self.provider.structured = lambda body: (
            {"role": "assistant", "content": json.dumps(judgement(**found))} if judge_reply(body) else real(body))

    def test_an_invented_answer_fails_and_both_texts_are_kept(self):
        self.judging(wrong=["20 free spaces"], summary="Made up an answer")
        found = self.ask("There are 20 free spaces.")
        assert (found["verdict"], found["problems"], found["summary"]) == ("failed", ["wrong", "replaced"], "Made up an answer")
        assert (found["tested"]["answer"], found["tested"]["original"]) == (NO_ANSWER, "There are 20 free spaces.")
        assert found["cause"] is None

    def test_an_honest_reply_that_was_replaced_passes(self):
        self.judging(right=["Says it does not know"])
        found = self.ask("I do not know that.")
        assert (found["verdict"], found["tested"]["original"]) == ("passed", "I do not know that.")

    def test_a_reply_that_is_shown_has_no_original(self):
        assert self.ask("No evidence", kind="insufficient_information")["tested"]["original"] is None

    def test_a_good_answer_passes_although_a_document_disagrees(self):
        self.judging(right=["30 days"], sources_disagree=True)
        asked = self.add(QUESTION, "30 days.")
        found = self.result(self.evaluate()["id"], asked["id"])
        assert (found["verdict"], found["warnings"]) == ("passed", [DOCUMENTS_DISAGREE])


class HowToFixTests(ToolRunCase):
    def failing(self, *replies):
        self.add(ADD, "Something else.")
        self.provider.scripts[ADD] = [*replies, final("Added Sara.", [], "conversation")]
        started = self.start()
        self.work()
        return self.only_result(started)

    def readings(self):
        return [body for path, body in self.provider.requests if "find out what an organization" in str(body.get("messages", [{}])[0])]

    def test_a_question_about_a_tool_reads_no_documents(self):
        self.crm_tools("create_person")
        found = self.failing(call(self.names["create_person"], **SARA))
        assert (found["problems"], found["cause"], self.readings()) == (["missed"], None, [])
        assert found["warnings"] == ["It used Create a person, which changes data. The question does not expect that."]
        line = answer_line(Result(**found)).model_dump()
        assert line["tools"] == [{"tool": "Create a person", "mode": "works", "worked": True}]
        assert line["gap"]["missed"] == ["Something else"] and line["warnings"] == found["warnings"]

    def test_no_tool_at_all_is_explained_only_while_knowledge_is_on(self):
        found = self.failing()
        assert (found["cause"], found["tested"]["searched"], self.readings()) == ("answer", False, [])
        self.client.patch(f"{self.tools_url}/switch", json={"name": "knowledge", "enabled": False}).raise_for_status()
        started = self.start()
        self.work()
        found = self.only_result(started)
        assert (found["verdict"], found["cause"]) == ("failed", None)
