"""UTC visitor activity calculated from retained exchanges, independent of purge."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import event

from app.repositories.dashboard_repository import DashboardRepository
from support import AppTestCase

NOW = datetime(2026, 12, 16, 12, tzinfo=timezone.utc)
DAY = timedelta(days=1)
SECOND = timedelta(seconds=1)


def seed_activity(db, org_id: str, now: datetime = NOW) -> None:
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    db.execute("update organizations set created_at = %s where id = %s", ((now - 40 * DAY).isoformat(), org_id))
    db.execute("update assistants set history_retention_days = 14 where org_id = %s", (org_id,))
    for name, thread, status, vote, at in [
        ("answer", "one", "answered", "up", midnight - SECOND),
        ("miss", "one", "no_answer", "down", midnight),
        ("greeting", "two", "conversation", None, now - SECOND),
        ("inflight", "two", "pending", None, now),
        ("older", "three", "answered", None, now - 10 * DAY),
        ("expired", "four", "answered", "down", now - 15 * DAY),
        ("future", "five", "answered", "down", now + SECOND),
    ]:
        db.execute("""
            insert into visitor_exchanges
                (org_id, id, conversation_id, version, question, answer, status, feedback, sources, channel_kind, channel_id,
                 created_at)
            values (%s, %s, %s, 1, 'private-question', 'private-answer', %s, %s, '[]', 'web',
                    (select id from channels where org_id = %s and kind = 'web'), %s)
        """, (org_id, org_id + name, thread, status, vote, org_id, at.isoformat()))


class ActivityTests(AppTestCase):
    def setUp(self):
        super().setUp()
        self.repository = DashboardRepository(self.services.engine)
        with self.database() as db:
            seed_activity(db, self.org_id)

    def test_conversations_across_midnight_and_updated_feedback(self):
        other = self.create_org("Other")
        with self.database() as db:
            seed_activity(db, other)
        activity = self.repository.activity(self.org_id, 7, NOW)
        self.assertEqual((activity.active_conversations, activity.completed, activity.unanswered), (2, 3, 1))
        self.assertEqual((activity.up, activity.down), (1, 1))
        self.assertEqual(len(activity.daily), 7)
        self.assertEqual(activity.daily[-2].answered, 1)
        today = activity.daily[-1]
        self.assertEqual((today.answered, today.conversation, today.no_answer), (0, 1, 1))
        # One conversation spans midnight, so it counts on both days and the days add up to more than the total.
        self.assertEqual([(day.conversations, day.up, day.down) for day in activity.daily[-3:]], [(0, 0, 0), (1, 1, 0), (2, 0, 1)])
        self.assertEqual(today.coverage, "partial")
        self.assertEqual(activity.daily[0].coverage, "full")
        self.assertEqual(activity.daily[0].answered, 0)
        self.api.history.exchanges.set_feedback(self.org_id, self.org_id + "miss", "up")
        changed = self.repository.activity(self.org_id, 30, NOW)
        self.assertEqual((changed.active_conversations, changed.completed, changed.up, changed.down), (3, 4, 2, 0))
        self.assertEqual(self.repository.activity(other, 7, NOW), activity)

    def test_coverage_includes_the_cutoff_second_before_any_purge(self):
        for shift, expected in [(-SECOND, 3), (timedelta(), 4), (SECOND, 4)]:
            with self.database() as db:
                db.execute("update visitor_exchanges set created_at = %s where org_id = %s and id = %s",
                           ((NOW - 14 * DAY + shift).isoformat(), self.org_id, self.org_id + "older"))
            result = self.repository.activity(self.org_id, 30, NOW)
            self.assertEqual(result.completed, expected)
            self.assertEqual(result.effective_from, NOW - 14 * DAY)
            self.assertEqual(len(result.daily), 30)
            self.assertEqual(result.daily[-15].coverage, "partial")
            self.assertEqual(result.daily[-16].coverage, "unavailable")
            self.assertIsNone(result.daily[-16].answered)
            self.assertEqual({result.daily[-16].conversations, result.daily[-16].up, result.daily[-16].down}, {None})
            self.assertEqual(result.daily[-14].coverage, "full")


class SummaryTests(AppTestCase):
    def test_activity_does_not_need_the_vector_service(self):
        with self.database() as db:
            seed_activity(db, self.org_id)
        url = self.base + "/dashboard"
        with patch("app.services.dashboard_service.utc_now", return_value=NOW):
            with patch.object(self.services.vectors, "client", None):
                data = self.client.get(url).json()
            self.assertEqual((data["completed"], data["days"]), (3, 7))
            self.assertEqual(data["serving"], [], "no channel is on")
            self.assertFalse(data["published"])
            with self.database() as db:
                db.execute("update assistants set history_retention_days = 1 where org_id = %s", (self.org_id,))
            short = self.client.get(url, params={"days": 30}).json()
            self.assertEqual(len(short["daily"]), 30)
            self.assertEqual(short["daily"][-3]["coverage"], "unavailable")
            self.assertEqual(short["completed"], 3)
        self.assertEqual(self.provider.requests, [])

    def test_empty_summary_and_bounds(self):
        url = self.base + "/dashboard"
        data = self.client.get(url).json()
        self.assertEqual(data["completed"], 0)
        self.assertEqual(data["daily"][-1]["answered"], 0)
        self.assertIsNone(data["daily"][0]["answered"])
        for days in ["", 0, 1, 8, 31, "invalid"]:
            self.assertEqual(self.client.get(url, params={"days": days}).status_code, 422)
        self.assertEqual(self.client.get(self.base_of("foreign") + "/dashboard").status_code, 404)
        self.client.post("/api/v1/auth/logout")
        self.assertEqual(self.client.get(url).status_code, 401)

    def test_counts_do_not_scale_with_retained_history(self):
        statements = []

        def observe(*args):
            statements.append(args[2])

        event.listen(self.services.engine, "before_cursor_execute", observe)
        self.addCleanup(event.remove, self.services.engine, "before_cursor_execute", observe)
        for size in (1, 100, 101, 1000):
            with self.database() as db:
                db.execute("""
                    insert into visitor_exchanges (org_id, id, conversation_id, version, question, answer,
                                                   status, sources, channel_kind, created_at)
                    select %s, 'v'||i, 'c'||i, 1, 'private-question', 'private-answer', 'answered', '[]', 'web', %s
                    from generate_series(1, %s) i on conflict do nothing
                """, (self.org_id, datetime.now(timezone.utc).isoformat(), size))
            statements.clear()
            response = self.client.get(self.base + "/dashboard?days=30")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(statements), 5, "the same queries for every size")
            serving = [sql for sql in statements if "FROM channels" in sql]
            self.assertEqual(len(serving), 1)
            self.assertIn("max(versions.number)", serving[0])
            self.assertNotIn("channels.secret", serving[0])
            self.assertNotIn("private-", response.text)
            self.assertEqual(response.json()["completed"], size)
            self.assertEqual(response.json()["active_conversations"], size)
            self.assertEqual(self.provider.requests, [])
