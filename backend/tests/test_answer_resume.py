"""An answer cut off anywhere continues from its last finished step and ends like one that was never interrupted."""
import json
from unittest.mock import patch

from langchain_core.language_models import BaseChatModel

from app.repositories.visitor_repository import VisitorRepository
from app.services.agent_service import CHANGE_UNCONFIRMED
from channel_fixture import inbound
from native_fixture import NATIVE_MODELS
from recovery_fixture import QUESTION, Died, call, dies_after, dies_after_sending, dies_at_save, final
from test_checkpoints import CheckpointCase
from tests.version_names import named


def together(*calls):
    """One reply that asks for several tools at once."""
    return {**calls[0], "tool_calls": [item for reply in calls for item in reply["tool_calls"]]}


def dies_at_model_call(number):
    return dies_after(BaseChatModel, "ainvoke", number, before=True)


class ResumeCase(CheckpointCase):
    def search(self, call_id="search", query="How long are returns accepted?"):
        return call("retrieve_knowledge", call_id, query=query)

    def outcome(self, delivery_id):
        """What the person and the workspace see, without times and without the order parallel calls finished in."""
        (answer, status, sources, steps), = self.query(
            "select answer, status, sources, steps from visitor_exchanges where id = %s", delivery_id)
        sources, steps = (json.loads(v) if isinstance(v, str) else v for v in (sources, steps))
        return {
            "answer": answer, "status": status,
            "steps": sorted((s["name"], s["status"], s.get("count")) for s in steps),
            "sources": sorted((s["kind"], s["filename"], steps[s["step"]]["name"]) for s in sources),
        }

    def every_crash_point(self, writes):
        """Answers once without a crash, then once for each place where progress is saved, dying before and after it."""
        with dies_at_save(0, False) as seen:
            whole = self.message("whole", thread="whole")
            self.run_delivery(whole)
        expected, total = self.outcome(whole), seen[0]
        self.assertEqual(self.status(whole)[0], "sent")
        self.assertGreater(total, 3)
        self.assertEqual(len(self.writes()), writes)
        unsure = 0
        for number in range(1, total + 1):
            for before in (True, False):
                with self.subTest(save=number, before=before):
                    self.notes.requests.clear()
                    self.fake.sent.clear()
                    name = f"{number}-{before}"
                    delivery_id = self.message(name, thread=name)
                    with dies_at_save(number, before):
                        self.crash(delivery_id)
                    self.restart(delivery_id)
                    self.assertEqual(self.status(delivery_id), ("sent", 2))
                    self.assertEqual(len(self.replies), 1, "one reply")
                    self.assertLessEqual(len(self.writes()), writes, "never a second change")
                    if self.replies == [CHANGE_UNCONFIRMED]:
                        unsure += 1
                        self.assertGreater(writes, 0)
                        self.assertEqual(len(self.writes()), writes)
                    else:
                        self.assertEqual(len(self.writes()), writes)
                        self.assertEqual(self.outcome(delivery_id), expected)
                    self.assertEqual(self.saved(), 0)
        return total * 2, unsure


class EveryCrashPointTests(ResumeCase):
    def test_a_search_then_a_read(self):
        self.script(self.search(), self.read_order(), final("30 days, open. [1] [2]", [1, 2]))
        _, unsure = self.every_crash_point(writes=0)
        self.assertEqual(unsure, 0)

    def test_two_reads_at_once(self):
        self.script(together(self.search(), self.read_order()), None, final("30 days, open. [1] [2]", [1, 2]))
        _, unsure = self.every_crash_point(writes=0)
        self.assertEqual(unsure, 0)

    def test_a_search_then_a_change(self):
        self.script(self.search(), self.add_note(), final("Added.", [1]))
        points, unsure = self.every_crash_point(writes=1)
        self.assertLessEqual(unsure, 3, f"only a crash between the change and its save is uncertain, of {points}")

    def test_a_read_and_a_change_at_once(self):
        self.script(together(self.read_order(), self.add_note()), None, final("Added.", [1, 2]))
        self.every_crash_point(writes=1)


class ResumeTests(ResumeCase):
    def resumed(self, *replies, model_call, question=QUESTION, thread="T"):
        """Crashes right before a model call, restarts, and returns the delivery and the requests the restart made."""
        self.script(*replies, question=question)
        delivery_id = self.message(thread, question=question, thread=thread)
        with dies_at_model_call(model_call):
            self.crash(delivery_id)
        self.provider.requests.clear()
        self.notes.requests.clear()
        return delivery_id

    def test_finished_steps_are_neither_repeated_nor_paid_for_again(self):
        delivery_id = self.resumed(self.search(), self.read_order(), final("Done. [1] [2]", [1, 2]), model_call=3)
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.chat_calls()), (["Done. [1] [2]"], 1))
        self.assertEqual(self.notes.requests, [])
        self.assertEqual([path for path, _ in self.provider.requests if "embeddings" in path], [])

    def test_a_crash_after_the_last_model_reply_needs_no_model_call(self):
        self.script(self.read_order(), final("Open. [1]", [1]))
        delivery_id = self.message()
        with patch.object(VisitorRepository, "finish", side_effect=Died()):
            self.crash(delivery_id)
        self.provider.requests.clear()
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.chat_calls()), (["Open. [1]"], 0))
        self.assertEqual(self.outcome(delivery_id)["sources"][0][-1], self.names["order"])

    def test_a_change_made_before_the_crash_is_reported_and_not_repeated(self):
        delivery_id = self.resumed(self.add_note(), final("Added.", [1]), model_call=2)
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.writes(), self.records()), (["Added."], [], ["done"]))

    def test_the_second_of_two_changes_is_still_made(self):
        self.script(self.add_note("a", "Gate code"), self.add_note("b", "1234"), final("Both added.", [1, 2]))
        delivery_id = self.message()
        with dies_at_model_call(2):
            self.crash(delivery_id)
        self.restart(delivery_id)
        self.assertEqual(self.writes(), [{"title": "Gate code"}, {"title": "1234"}])
        self.assertEqual((self.replies, self.records()), (["Both added."], ["done", "done"]))

    def test_a_crash_while_the_second_change_is_sent_is_uncertain(self):
        self.script(self.add_note("a", "Gate code"), self.add_note("b", "1234"), final("Both added.", [1, 2]))
        delivery_id = self.message()
        with dies_after_sending(2):
            self.crash(delivery_id)
        self.restart(delivery_id)
        self.assertEqual((len(self.writes()), self.replies), (2, [CHANGE_UNCONFIRMED]))

    def test_the_tool_budget_survives_the_crash(self):
        """The same request again is a duplicate, in a continued answer as in any other."""
        delivery_id = self.resumed(self.read_order("a"), self.read_order("b"), final("Open. [1]", [1]), model_call=2)
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.notes.requests), (["Open. [1]"], []))
        tools = [body.get("tools") for path, body in self.provider.requests if path.endswith("/chat/completions")]
        self.assertEqual([bool(item) for item in tools], [True, False], "the last call gets no tools")

    def test_a_crash_after_the_budget_was_reached_still_gets_no_tools(self):
        self.script(self.read_order("a"), self.read_order("b"), final("Open. [1]", [1]))
        delivery_id = self.message()
        with dies_at_model_call(3):
            self.crash(delivery_id)
        self.provider.requests.clear()
        self.restart(delivery_id)
        body, = [body for path, body in self.provider.requests if path.endswith("/chat/completions")]
        self.assertEqual((self.replies, body.get("tools")), (["Open. [1]"], None))

    def test_a_failed_tool_call_is_remembered(self):
        self.notes.statuses = [500]
        delivery_id = self.resumed(self.read_order(), final("I could not read it.", [], "conversation"), model_call=2)
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.notes.requests), (["I could not read it."], []))
        self.assertEqual([step[1] for step in self.outcome(delivery_id)["steps"]], ["failed"])

    def test_changed_conditions_start_the_answer_over(self):
        def new_version():
            self.client.post(self.base + "/versions", json=named()).raise_for_status()
            # The new version froze no tools, so the model has only the knowledge.
            self.script(self.search(), final("30 days. [1]", [1]))

        def new_instructions():
            self.client.patch(f"{self.base}/channels/{self.slacks[self.org_id]}",
                              json={"instructions": "Be brief."}).raise_for_status()

        for name, change, reply in (("instructions", new_instructions, "Open. [1]"), ("version", new_version, "30 days. [1]")):
            with self.subTest(name):
                self.fake.sent.clear()
                delivery_id = self.resumed(self.read_order(), final("Open. [1]", [1]), model_call=2, thread=name)
                change()
                self.restart(delivery_id)
                self.assertEqual((self.replies, self.chat_calls()), ([reply], 2))
                self.assertEqual(len(self.outcome(delivery_id)["steps"]), 1, "no step of the abandoned attempt")

    def test_changed_conditions_after_a_change_are_uncertain(self):
        delivery_id = self.resumed(self.add_note(), final("Added.", [1]), model_call=2)
        self.client.patch(f"{self.base}/channels/{self.slacks[self.org_id]}", json={"instructions": "Be brief."}).raise_for_status()
        with self.assertLogs(level="WARNING"):
            self.restart(delivery_id)
        self.assertEqual((self.replies, self.writes(), self.chat_calls()), ([CHANGE_UNCONFIRMED], [], 0))

    def test_unreadable_progress_starts_over(self):
        damage = {
            "bytes": "update checkpoint_blobs set blob = '\\xc1c1'::bytea where blob is not null",
            "type": "update checkpoint_blobs set type = 'other'",
            "missing": "delete from checkpoint_blobs",
            "shape": """update checkpoints set checkpoint = '{"v": 4}'""",
        }
        for name, sql in damage.items():
            with self.subTest(name):
                self.fake.sent.clear()
                delivery_id = self.resumed(self.read_order(), final("Open. [1]", [1]), model_call=2, thread=name)
                self.query(sql)
                self.restart(delivery_id)
                self.assertEqual((self.replies, self.status(delivery_id)[0]), (["Open. [1]"], "sent"))
                self.assertEqual(len(self.notes.requests), 1, "read again")

    def test_unreadable_progress_after_a_change_never_repeats_it(self):
        delivery_id = self.resumed(self.add_note(), final("Added.", [1]), model_call=2)
        self.query("update checkpoint_blobs set blob = '\\xc1c1'::bytea where blob is not null")
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.writes()), ([CHANGE_UNCONFIRMED], []))

    def test_a_tool_removed_after_the_crash_is_not_called(self):
        delivery_id = self.resumed(self.read_order(), final("Open. [1]", [1]), model_call=2)
        for item in self.client.get(self.base + "/tools").json()["connectors"]:
            self.client.delete(f"{self.base}/tools/connectors/{item['id']}").raise_for_status()
        self.script(final("I cannot read orders.", [], "conversation"))
        self.restart(delivery_id)
        self.assertEqual((self.replies, self.notes.requests), (["I cannot read orders."], []))

    def test_two_organizations_with_the_same_message_stay_apart(self):
        other = self.create_org("Globex")
        self.go_live(other)
        self.add_slack(other)
        names = self.publish_tools(other)
        self.script(call(names["order"], "order", number=42), final("Closed. [1]", [1]), question="Is order 42 open?")
        mine = self.resumed(self.read_order(), final("Open. [1]", [1]), model_call=2)
        theirs = self.receive(inbound("T", text="Is order 42 open?", thread="T"), other)
        self.restart(theirs, org_id=other)
        self.assertGreater(self.saved(), 0, "the other organization's answer leaves ours alone")
        self.assertEqual(self.saved(other), 0)
        self.restart(mine)
        self.assertEqual(self.replies, ["Closed. [1]", "Open. [1]"])
        self.assertEqual(self.saved(), 0)

    def test_a_follow_up_message_starts_fresh(self):
        first = self.resumed(self.read_order(), final("Open. [1]", [1]), model_call=2)
        self.restart(first)
        self.provider.requests.clear()
        self.run_delivery(self.message("second", thread="T"))
        self.assertEqual(self.chat_calls(), 2, "nothing of the first message's progress is reused")
        self.assertEqual(self.replies, ["Open. [1]"] * 2)


class NativeResumeTests(ResumeCase):
    def test_signed_tool_calls_survive_a_restart(self):
        self.provider.mode, self.provider.native_requests = "ok", []
        for name in ("anthropic", "gemini"):
            with self.subTest(name):
                self.fake.sent.clear()
                self.client.patch(self.base + "/settings", json={
                    "provider": name, "api_key": name + "-fixture", "chat_model": NATIVE_MODELS[name]}).raise_for_status()
                self.client.post(self.base + "/versions", json=named()).raise_for_status()
                delivery_id = self.message(name, question="How long?", thread=name)
                with dies_at_model_call(2):
                    self.crash(delivery_id)
                self.provider.native_requests.clear()
                self.restart(delivery_id)
                self.assertEqual((self.replies, len(self.provider.native_requests)), (["30 days. [1]"], 1))
