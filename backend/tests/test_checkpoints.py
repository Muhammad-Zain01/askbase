"""The saved progress of a channel answer: there while it is written, gone once it is settled, and never another
organization's."""
import asyncio
import warnings
from threading import Event
from unittest.mock import patch

import pytest
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg import AsyncConnection
from sqlalchemy import inspect

from app.models.checkpoint import PROGRESS, checkpoint_migrations
from app.workers.worker import maintain
from native_fixture import NATIVE_MODELS
from recovery_fixture import QUESTION, SECRET, RecoveryCase, dies_after_sending, dies_at_save, final
from support import chat_result
from tests.postgres import test_schema as isolated_schema

TABLES = [table.name for table in PROGRESS]


def shape(engine):
    found = inspect(engine)
    return {name: (
        [(c["name"], str(c["type"]), c["nullable"], c["default"]) for c in found.get_columns(name)],
        found.get_pk_constraint(name)["constrained_columns"],
        [(i["name"], i["column_names"], i["unique"]) for i in found.get_indexes(name)],
    ) for name in [*TABLES, checkpoint_migrations.name]}


def test_our_tables_are_the_ones_the_package_would_make():
    """Fails when an upgraded package needs another revision of ours."""
    async def package_setup(url):
        async with await AsyncConnection.connect(url, autocommit=True) as connection:
            await AsyncPostgresSaver(connection).setup()

    with isolated_schema() as ours, isolated_schema(initialize=False) as theirs:
        asyncio.run(package_setup(theirs.url.set(drivername="postgresql").render_as_string(hide_password=False)))
        assert shape(ours) == shape(theirs)
        versions = "select array_agg(v order by v) from checkpoint_migrations"
        with ours.connect() as a, theirs.connect() as b:
            assert a.exec_driver_sql(versions).scalar() == b.exec_driver_sql(versions).scalar()


class CheckpointCase(RecoveryCase):
    def saved(self, org_id=None):
        return sum(self.query(f"select count(*) from {name} where thread_id like %s", f"{org_id or self.org_id}:%")[0][0]
                   for name in TABLES)


class SavedProgressTests(CheckpointCase):
    def test_progress_is_saved_while_answering_and_deleted_once_settled(self):
        self.script(self.read_order(), final("Open. [1]", [1]))
        during = []
        original = self.fake.send
        self.fake.send = lambda *args: (during.append(self.saved()), original(*args))
        self.run_delivery(self.message())
        self.assertEqual(self.replies, ["Open. [1]"])
        self.assertGreater(during[0], 0)
        self.assertEqual(self.saved(), 0)

    def test_a_failed_answer_leaves_no_progress(self):
        self.script({"role": "assistant", "content": "broken"})
        delivery_id = self.message()
        with self.assertLogs(level="WARNING"):
            self.run_delivery(delivery_id)
        self.assertEqual((self.status(delivery_id)[0], self.saved()), ("failed", 0))

    def test_no_credential_is_saved(self):
        self.script(self.read_order(), self.add_note(), final("Done.", [1]))
        delivery_id = self.message()
        with dies_after_sending(2):
            self.crash(delivery_id)
        self.assertGreater(self.saved(), 0)
        for name in TABLES:
            dump = b"".join(str(row).encode() for row in self.query(f"select * from {name}"))
            self.assertNotIn(SECRET.encode(), dump)
            self.assertNotIn(b"test-only", dump, "the model key")

    def test_only_channel_messages_save_progress(self):
        saved = []
        opened = self.services.checkpoints.open
        with patch.object(self.services.checkpoints, "open", lambda: (saved.append(1), opened())[1]):
            self.assertIn("30 days", chat_result(self.client.post(f"{self.public()}/chat", json={"question": "How long?"}))["answer"])
            key = self.create_key()["key"]
            self.assertEqual(self.respond(key).status_code, 200)
            chat_result(self.client.post(self.base + "/chat", json={"question": "How long?"}))
        self.assertEqual((saved, self.saved()), ([], 0))

    def test_maintenance_removes_abandoned_progress_and_nothing_else(self):
        other = self.create_org("Globex")
        self.go_live(other)
        self.add_slack(other, name="Theirs")
        self.publish_tools(other)
        self.script(self.add_note(), final("Added.", [1]))
        removed = self.add_slack(name="Removed")
        waiting, gone = self.message("E1"), self.receive(self.inbound("E2"), channel_id=removed)
        with dies_after_sending():
            self.crash(waiting)
        with dies_after_sending():
            self.crash(gone)
        both = self.saved()
        self.services.checkpoints.purge(other)
        self.assertEqual(self.saved(), both, "another organization's cleanup")
        self.client.delete(f"{self.base}/channels/{removed}").raise_for_status()
        stopped = Event()
        with patch.object(stopped, "wait", lambda seconds: stopped.set()):
            maintain(self.services, stopped)
        left = {row for name in TABLES for row, in self.query(f"select distinct thread_id from {name}")}
        self.assertEqual(left, {f"{self.org_id}:{waiting}"}, "a message still to be answered keeps its progress")
        self.services.checkpoints.delete(other, waiting)
        self.assertGreater(self.saved(), 0, "the same id in another organization is another thread")

    @staticmethod
    def inbound(name):
        from channel_fixture import inbound
        return inbound(name, text=QUESTION)

    def test_an_answer_makes_few_saves_and_saves_no_unknown_types(self):
        """The number of saves, not their time, which depends on how busy the computer is."""
        self.script(self.read_order(), final("Open. [1]", [1]))
        with warnings.catch_warnings(), self.assertNoLogs("langgraph.checkpoint", "WARNING"), dies_at_save(0, False) as saves:
            warnings.simplefilter("error")
            self.run_delivery(self.message())
        self.assertEqual(self.replies, ["Open. [1]"])
        self.assertLessEqual(saves[0], 24)


class NativeProviderTests(CheckpointCase):
    def test_native_providers_answer_with_progress_saved(self):
        self.provider.mode, self.provider.native_requests = "ok", []
        for name in ("anthropic", "gemini"):
            with self.subTest(name):
                self.fake.sent.clear()
                self.client.patch(self.base + "/settings", json={
                    "provider": name, "api_key": name + "-fixture", "chat_model": NATIVE_MODELS[name]}).raise_for_status()
                self.publish_plain()
                self.run_delivery(self.message(name, question="How long?", thread=name))
                self.assertEqual(self.replies, ["30 days. [1]"])
        self.assertEqual(self.saved(), 0)

    def publish_plain(self):
        from tests.version_names import named
        self.client.post(self.base + "/versions", json=named()).raise_for_status()


if __name__ == "__main__":
    pytest.main([__file__])
