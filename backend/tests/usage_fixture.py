"""Deterministic Ragas workload with real model, embedding, review and judge clients."""
import asyncio
import json
from types import SimpleNamespace

from app.services.evaluation_generation import GroundingReview
from support import call

PASSAGE = "Returns are accepted within 30 days."


def generation_workload(llm, embeddings):
    def generate(documents, **kwargs):
        assert documents[0].page_content == PASSAGE
        assert len(embeddings.embed_documents([PASSAGE])) == 1
        assert len(asyncio.run(embeddings.aembed_documents([PASSAGE, PASSAGE]))) == 2
        llm.generate("Generate a candidate from the fixture.", GroundingReview)
        sample = SimpleNamespace(user_input="How long are returns accepted?", reference="30 days.",
                                 reference_contexts=[PASSAGE])
        return SimpleNamespace(samples=[SimpleNamespace(eval_sample=sample)])

    return SimpleNamespace(generate_with_chunks=generate)


def structured_reply(body):
    fields = {"accepted": True, "evidence": [{"passage": 1, "quote": PASSAGE}]}
    if "verdict" in json.dumps(body):
        fields = {"verdict": 1, "reason": "The passage contains the answer."}
    if body.get("tools"):
        return call(body["tools"][0]["function"]["name"], **fields)
    return {"role": "assistant", "content": json.dumps(fields)}


def seed_usage(origin, database_url, case):
    import psycopg
    from dashboard_fixture import prepare

    first, second = prepare(origin, database_url, case)
    with psycopg.connect(database_url) as db:
        for tenant, count in [(first, 4 if case == "E5-D" else 1), (second, 1000)]:
            db.execute("""
                insert into usage_attempts (org_id,id,parent_id,started_at,channel,operation,provider,
                                            status,quantities,basis,amount,currency,revision,source)
                select %s, gen_random_uuid(), gen_random_uuid(), now(), 'draft','python','local',
                       'completed','{}',case i when 2 then 'free' when 3 then 'unpriced'
                                             when 4 then 'estimated' else 'reported' end,
                       case i when 2 then 0 when 3 then null when 4 then 0.0029 else 0.003 end,
                       case i when 3 then null when 4 then 'EUR' else 'USD' end, 'v1',
                       case i when 2 then 'operator' when 3 then null when 4 then 'operator' else 'provider' end
                from generate_series(%s::int,%s::int) i
            """, (tenant, 5 if count == 1000 else 1, 1004 if count == 1000 else count))


def check_usage(engine, case):
    from sqlalchemy import text

    with engine.connect() as db:
        for org, name in db.execute(text("select id, name from organizations")):
            rows = db.execute(text("""
                select channel, operation, count(*) from usage_attempts
                where org_id=:org group by channel, operation
            """), {"org": org}).all()
            if case != "E5-B":
                expected = 1000 if name == "Workspace B" else 4 if case == "E5-D" else 1
                assert rows == [("draft", "python", expected)]
            else:
                counts = {(channel, op): n for channel, op, n in rows}
                expected = {("publication", "vector_write"): 1, ("import", "fetch"): 2}
                for channel, n in (("import", 1), ("ingestion", 1), ("reindex", 2)):
                    for operation in ("embed_document", "extract", "vector_write"):
                        expected[channel, operation] = n
                for channel in ("draft", "version", "hosted", "response_api", "evaluation"):
                    expected[channel, "answer"] = 2
                    expected[channel, "embed_query"] = 1
                    expected[channel, "vector_search"] = 1
                expected.update({("generation", "generate"): 1, ("generation", "review"): 1,
                                 ("generation", "embed_generation"): 2, ("evaluation", "judge"): 1})
                assert counts == expected, counts


class WebsiteConnection:
    """Fake the pinned socket, leaving robots and page measurement intact."""
    requests = []

    def __init__(self, host, port, timeout):
        assert host == "example.com" and port == 443

    def request(self, method, path, headers):
        assert method == "GET" and path in ("/robots.txt", "/")
        self.requests.append(path)
        self.path = path

    def getresponse(self):
        from email.message import Message
        from io import BytesIO

        headers = Message()
        headers["Content-Type"] = "text/plain"
        body = b"User-agent: *\nAllow: /" if self.path == "/robots.txt" else b"Store hours are weekdays only."
        return SimpleNamespace(status=200, getheader=headers.get, headers=headers, read1=BytesIO(body).read1)

    def close(self):
        pass
