"""An evaluation harness: one ingested document, captured jobs and a local evaluation model that compares text."""
import json
from unittest.mock import patch

from sqlalchemy import Engine, text

from app.services.evaluation_prompts import DRAFT_ANSWER, JUDGE, READ_PASSAGES, WRITE_QUESTIONS
from support import AppTestCase, agent_message, call, final

QUESTION = "How long are returns accepted?"


# What the writer asks about a passage that starts with this word.
TOPICS = {"Returns": QUESTION, "Shipping": "How much is shipping?"}


def asked_of(body: dict, instructions: str) -> dict | None:
    """The data of a request with these instructions, or None for any other request."""
    system, data = (message["content"] for message in body["messages"][:2])
    return json.loads(data) if str(system).startswith(instructions) else None


def says(reply: dict) -> dict:
    return {"role": "assistant", "content": json.dumps(reply)}


def judgement(**found) -> dict:
    """A reply of the judge that found nothing but this."""
    return {**dict.fromkeys(("right", "missed", "wrong", "made_up"), []), "sources_disagree": False, "summary": "As expected", **found}


def judge_reply(body: dict) -> dict | None:
    """What the judge says, or None when the request is not for the judge. It passes an answer that holds the good one."""
    asked = asked_of(body, JUDGE)
    if asked is None:
        return None
    expected = "No evidence" if asked["expects"] == "not_covered" else asked["good_answer"].rstrip(".")
    passed = expected in asked["new_answer"]
    return says(judgement(right=[expected]) if passed else judgement(
        **{"wrong" if asked["expects"] == "not_covered" else "missed": [expected]}, summary=f"It does not say: {expected}"))


def topic_of(passage: dict) -> str:
    return passage["text"].split()[0]


def answers_about(passage: dict, question: str) -> bool:
    """Whether a passage is about what the question names, in the singular or plural."""
    return topic_of(passage).lower().rstrip("s") in question.lower()


def writer_reply(body: dict) -> dict | None:
    """One question for each passage it knows the topic of, with the whole passage as the good answer."""
    data = asked_of(body, WRITE_QUESTIONS)
    if data is None:
        return None
    return says({"questions": [
        {"question": TOPICS[topic_of(passage)], "good_answer": passage["text"],
         "quotes": [{"passage": passage["number"], "quote": passage["text"]}]}
        for passage in data["passages"] if topic_of(passage) in TOPICS][:data["count"]]})


def draft_reply(body: dict) -> dict | None:
    """The first passage whose topic the question names, or that nothing covers it."""
    data = asked_of(body, DRAFT_ANSWER)
    if data is None:
        return None
    for passage in data["passages"]:
        if answers_about(passage, data["question"]):
            return says({"covered": True, "good_answer": passage["text"],
                         "quotes": [{"passage": passage["number"], "quote": passage["text"]}]})
    return says({"covered": False})


def reading_reply(body: dict) -> dict | None:
    """Which passages about the question hold the good answer, and which say something else."""
    data = asked_of(body, READ_PASSAGES)
    if data is None:
        return None
    about = [passage for passage in data["passages"] if answers_about(passage, data["question"])]
    states = [passage["number"] for passage in about if data["good_answer"].rstrip(".") in passage["text"]]
    return says({"states": states, "differs": [passage["number"] for passage in about if passage["number"] not in states]})


def evaluator_or_answer(provider):
    """Replies as the evaluation model to its requests, and as the assistant to everything else without a knowledge tool."""
    return lambda body: (judge_reply(body) or reading_reply(body) or writer_reply(body) or draft_reply(body)
                         or agent_message(body["messages"], provider.scripts))


class EvaluationHarness(AppTestCase):
    """Run the API with one ingested document and capture published jobs without Redis."""

    def setUp(self):
        self.publish = self.enterContext(patch("app.composition.publish_evaluation"))
        super().setUp()
        self.service = self.services.evaluations
        self.repo = self.service.repository
        self.provider.structured = evaluator_or_answer(self.provider)
        self.addCleanup(delattr, self.provider, "structured")
        self.url = f"{self.base}/evaluations"
        self.upload()

    def add(self, question=QUESTION, good_answer="30 days.", status="approved", **values):
        response = self.client.post(f"{self.url}/questions", json={
            "question": question, "good_answer": good_answer, "status": status, **values})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def start(self, target="draft"):
        response = self.client.post(f"{self.url}/runs", json={"target": target})
        self.assertEqual(response.status_code, 202, response.text)
        return response.json()

    def work(self):
        """What the worker does: takes the next queued job of the organization and runs it."""
        job_id, = self.repo.queued_ids(self.org_id)[:1]
        self.service.execute(self.org_id, job_id)

    def evaluate(self, target="draft"):
        started = self.start(target)
        self.work()
        return self.report(started)

    def report(self, started):
        return self.client.get(f"{self.url}/runs/{started['run_id']}").json()

    def results(self, run_id):
        return self.client.get(f"{self.url}/runs/{run_id}/results").json()

    def result(self, run_id, question_id):
        return self.client.get(f"{self.url}/runs/{run_id}/results/{question_id}").json()

    def job(self, started):
        return self.client.get(f"{self.url}/jobs/{started['job_id']}").json()

    def retry(self, started):
        return self.client.post(f"{self.base}/jobs/{started['job_id']}/retry")

    def judged(self):
        """How many answers the judge was asked about."""
        return sum(judge_reply(body) is not None for path, body in self.provider.requests if path.endswith("/chat/completions"))


def check_evaluation(engine: Engine) -> None:
    """What the evaluation journey leaves behind: one failed answer fixed, one still failing, and one good refusal."""
    with engine.connect() as db:
        questions = db.execute(text("select question, status, origin, good_answer, bad_answer from evaluation_questions")).all()
        assert sorted(questions) == [
            ("Does shipping cost anything?", "pending", "written", "Shipping costs 5 dollars.", None),
            (QUESTION, "approved", "conversation", "45 days.", "30 days."),
            ("How much is shipping?", "approved", "generated", "Shipping costs 5 dollars.", None),
            ("Unknown?", "approved", "written", None, None)]
        runs = db.execute(text("select id from evaluation_runs order by created_at")).scalars().all()
        results = [sorted(db.execute(text("select verdict, coalesce(cause, '') from evaluation_results where run_id = :run"),
                                     {"run": run}).all()) for run in runs]
        assert results == [[("failed", "answer"), ("failed", "wrong"), ("passed", "")],
                           [("failed", "answer"), ("passed", ""), ("passed", "")]]
        assert set(db.execute(text("select status from evaluation_jobs")).scalars()) == {"completed"}


def add_lead(body: dict) -> dict:
    """An assistant that forgets the email address until its instructions ask for it, and the judge."""
    if reply := judge_reply(body):
        return reply
    if body["messages"][-1]["role"] == "tool":
        return final("Ana Lee was added.", [], "conversation")
    tool, = body["tools"]
    email = {"email": "ana@example.org"} if "Always send the email" in str(body["messages"][0]["content"]) else {}
    return call(tool["function"]["name"], name="Ana Lee", **email)


def check_tool_evaluation(engine: Engine, requests: list) -> None:
    """The first run misses a detail and the second passes. Both practise: the model read the person's reply, and no
    change was recorded."""
    with engine.connect() as db:
        results = db.execute(text("select r.verdict, r.problems, r.data from evaluation_results r"
                                  " join evaluation_runs e on e.id = r.run_id order by e.created_at")).all()
        assert [(row.verdict, row.problems) for row in results] == [("failed", ["tool"]), ("passed", [])]
        calls = [call for row in results for call in row.data["tested"]["tools"]]
        assert [(call["mode"], call["sent"]) for call in calls] == [
            ("reply", {"name": "Ana Lee"}), ("reply", {"name": "Ana Lee", "email": "ana@example.org"})]
        assert db.execute(text("select count(*) from evaluation_writes")).scalar() == 0
    read = [str(message["content"]) for _, body in requests for message in body.get("messages", []) if message["role"] == "tool"]
    assert len(read) == 2 and all("Lead 7 was added." in reply for reply in read)
    assert "fixture-lead-key" not in str(requests)
