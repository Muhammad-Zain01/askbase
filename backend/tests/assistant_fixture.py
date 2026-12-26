"""Persisted assistant and model observations for the browser journeys."""
from collections import Counter
from contextlib import contextmanager
import json
from unittest.mock import patch

import httpx
from sqlalchemy import Engine, text

from app.services.tool_service import SCRAPERS


@contextmanager
def simulated_tools(case: str):
    """Exercise the real catalog, permissions, SDK and persistence with isolated transports."""
    if case not in ("E3-C", "E3-D", "E3-G"):
        yield
        return
    counts = Counter()

    def remote(request: httpx.Request) -> httpx.Response:
        if case == "E3-G":
            assert request.method == "POST" and request.url.path == "/notes"
            assert request.headers["x-api-key"] == "fixture-rotated"
            assert json.loads(request.content) == {"title": "Delivery"}
            counts["writes"] += 1
            return httpx.Response(201, json={"status": "Added", "hidden": "excluded-field"})
        assert request.method == "GET"
        counts["preview"] += 1
        return httpx.Response(200, json={"state": "Open"})

    def reader(key, value, origins, *, before_request):
        before_request()
        counts["reader"] += 1
        assert origins == ["https://example.org"] and key == "fixture-web"

    def search(key, capability, value, origins, check, **kwargs):
        check()
        counts[capability] += 1
        return []

    with (
        patch.object(SCRAPERS["firecrawl"], "scrape", reader),
        patch.object(SCRAPERS["firecrawl"], "run", search),
        patch("app.tools.outbound.public_addresses", return_value=["93.184.216.34"]),
        patch("app.tools.outbound.httpx.AsyncHTTPTransport", side_effect=lambda **_: httpx.MockTransport(remote)),
    ):
        yield
    print("Simulated capabilities", dict(counts))
    if case == "E3-G":
        assert counts == {"writes": 1}
        return
    if case == "E3-C":
        assert counts == {"reader": 1, "search_web": 1, "preview": 1}
    else:
        assert counts == {"reader": 1, "preview": 2}


def check_assistant(engine: Engine, case: str, requests: list) -> None:
    with engine.connect() as db:
        org = db.execute(text("select id from organizations where name = 'Workspace A'")).scalar_one()
        saved = db.execute(text("""
            select instructions, top_k, show_sources,
              exists (select 1 from channels c where c.org_id = a.org_id and c.enabled) from assistants a where org_id = :org
        """), {"org": org}).one()
        if case == "E3-G":
            versions = db.execute(text("""
                select snapshot, tools from versions where org_id = :org order by number
            """), {"org": org}).all()
            assert [v.snapshot for v in versions] == [1, 1]
            operation, = versions[0].tools["operations"]
            assert operation["definition"]["request"]["method"] == "POST"
            assert versions[1].tools["operations"] == [] and versions[1].tools["knowledge"]
            answer, = db.execute(text("""
                select version, sources from visitor_exchanges where org_id = :org
            """), {"org": org}).all()
            assert answer.version == 1 and answer.sources[0]["kind"] == "tool"
            assert "fixture-rotated" not in str(versions) + str(requests) + str(answer)
            assert "excluded-field" not in str(requests) + str(answer)
            return
        if case == "E3-B":
            rows = db.execute(text("select role from messages where org_id = :org"), {"org": org})
            assert sorted(rows.scalars()) == ["assistant", "user"]
        if case == "E3-D":
            result = db.execute(text("select data from evaluation_results where org_id = :org"), {"org": org}).scalar_one()
            assert result["metrics"]["expected_behavior"]["value"] == 1
            assert db.execute(text("select count(*) from visitor_exchanges where org_id = :org"), {"org": org}).scalar_one() == 3
        if case == "E3-C":
            web = db.execute(text("""
                select origins, restrict_websites, verified, encrypted_key from tool_connections
                where org_id = :org and provider = 'firecrawl'
            """), {"org": org}).one()
            assert web[:3] == ("https://example.org", True, True) and "fixture-web" not in web.encrypted_key
            connector = db.execute(text("""
                select enabled, changed from draft_connectors where org_id = :org
            """), {"org": org}).one()
            assert connector == (["lookup"], [])
        versions = db.execute(text("select settings from versions where org_id = :org"), {"org": org}).scalars().all()
    if case == "E3-A":
        assert saved == ("Use the synthetic return policy.", 3, False, False)
        version, = versions
        assert version["instructions"] == "" and version["top_k"] == 5
        prompts = [body["messages"][0]["content"] for path, body in requests if path.endswith("/chat/completions")]
        assert len(prompts) == 2 and all(saved.instructions in prompt for prompt in prompts)
    elif case == "E3-O":
        assert saved == ("Answer in one sentence.", 5, True, True)
        assert sorted(version["instructions"] for version in versions) == ["", "Answer in one sentence."]
        with engine.connect() as db:
            changes = db.execute(text("select tool, target, status from key_actions order by created_at")).all()
        assert changes == [("publish_draft", "Shorter answers", "failed"), ("update_instructions", "Draft", "done"),
                           ("publish_draft", "v2: Shorter answers", "done")]
    elif case in ("E3-D", "E3-L", "E3-M"):
        assert saved == ("", 5, True, True) and len(versions) == 1
    else:
        assert saved == ("", 5, True, False)
        assert not versions
