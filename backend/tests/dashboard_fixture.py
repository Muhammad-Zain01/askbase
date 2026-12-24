"""Browser data and independent persistence checks for dashboard journeys."""
from contextlib import contextmanager
from time import monotonic, sleep
from unittest.mock import patch

import psycopg
from httpx import Client
from sqlalchemy import text

from support import org_setup
from test_dashboard import DAY, NOW, seed_activity


def prepare(origin: str, database_url: str, case: str) -> tuple[str, str]:
    with Client(base_url=origin + "/api/v1/", trust_env=False) as api:
        api.post("auth/register", json={
            "name": "Fixture Owner", "email": "owner@example.org", "password": "synthetic browser fixture",
            "organization": org_setup("Workspace A"),
        }).raise_for_status()
        first = api.get("orgs").raise_for_status().json()[0]["id"]
        second = api.post("orgs", json=org_setup("Workspace B")).raise_for_status().json()["id"]
        if case == "E1-B":
            base = f"orgs/{first}/"
            api.post(base + "ingest", files={"file": ("policy.md", b"Returns within 30 days.")}).raise_for_status()
            deadline = monotonic() + 20
            while api.get(base + "jobs").raise_for_status().json()[0]["status"] != "completed":
                if monotonic() > deadline:
                    raise RuntimeError("Dashboard source never reached ready")
                sleep(0.1)
            api.post(base + "versions", json={"name": "Returns policy"}).raise_for_status()
            web = next(item["id"] for item in api.get(base + "channels").raise_for_status().json() if item["kind"] == "web")
            api.patch(f"{base}channels/{web}", json={"enabled": True}).raise_for_status()
        if case == "E1-C":
            api.post(f"orgs/{second}/members", json={
                "email": "outsider@example.org", "password": "synthetic browser fixture",
            }).raise_for_status()
    with psycopg.connect(database_url) as db:
        if case == "E1-D":
            db.execute("update organizations set created_at = %s where id = %s", ((NOW - 4 * DAY).isoformat(), first))
            db.execute("update organizations set created_at = %s where id = %s", ((NOW - 3 * DAY).isoformat(), second))
            db.execute("update assistants set history_retention_days = 1 where org_id = %s", (second,))
            db.execute("""
                insert into visitor_exchanges (org_id, id, conversation_id, version, question, answer,
                                               status, sources, channel_kind, created_at)
                select %s, 'v'||i, 'c'||i, 1, 'fixture', 'test', 'answered', '[]', 'web', %s
                from generate_series(1, 1000) i
            """, (second, NOW.isoformat()))
        else:
            seed_activity(db, first)
            if case == "E1-B":
                db.execute("""
                    insert into visitor_exchanges (org_id, id, conversation_id, version, question, answer,
                                                   status, sources, channel_kind, created_at)
                    values (%s, 'other', 'other', 1, 'foreign-marker', 'test', 'answered', '[]', 'web', %s)
                """, (second, NOW.isoformat()))
            db.execute("update organizations set created_at = %s where id = %s", ((NOW - DAY).isoformat(), second))
    return first, second


@contextmanager
def dashboard_fixture(origin: str, database_url: str, case: str):
    if case not in ("E1-B", "E1-C", "E1-D"):
        yield
        return
    prepare(origin, database_url, case)
    # Opening Dashboard lists the latest conversations, which purges by retention. Keep that on the same fixed clock.
    with (patch("app.services.dashboard_service.utc_now", return_value=NOW),
          patch("app.repositories.visitor_repository.cutoff", lambda days: (NOW - days * DAY).isoformat())):
        yield


def check_dashboard(engine, case: str) -> None:
    with engine.connect() as db:
        orgs = dict(db.execute(text("select name, id from organizations")).all())
        assert set(orgs) == {"Workspace A", "Workspace B"}
        # The expired and the abandoned pending exchange of seed_activity are gone once Dashboard has been opened.
        for name, expected in zip(("Workspace A", "Workspace B"),
                                  {"E1-A": (0, 0), "E1-B": (5, 1), "E1-C": (5, 0), "E1-D": (0, 1000)}[case]):
            count = db.scalar(text("select count(*) from visitor_exchanges where org_id = :org"), {"org": orgs[name]})
            assert count == expected
        if case == "E1-B":
            org = orgs["Workspace A"]
            assert db.scalar(text("select feedback from visitor_exchanges where org_id = :org and id = :id"),
                             {"org": org, "id": org + "miss"}) == "up"
