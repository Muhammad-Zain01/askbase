"""Bounded local website responses and independent checks for Knowledge journeys."""
from collections.abc import Callable
from dataclasses import replace

from sqlalchemy import Engine, text

from app.core.errors import ServiceError
from app.repositories.vector_repository import Target, VectorRepository
from app.services.website_crawler import Response
from test_sources import ROOT, fixture_fetch


Allowed = Callable[[str], bool]


def website(case: str) -> Callable[[str, Allowed], Response]:
    fail_billing = case == "E2-C"

    def fetch(url: str, allow: Allowed) -> Response:
        nonlocal fail_billing
        if fail_billing and url == ROOT + "billing":
            fail_billing = False
            raise ServiceError(502, "The page is temporarily unavailable.")
        return long_page(url, allow)

    return fetch


def long_page(url: str, allow: Allowed) -> Response:
    response = fixture_fetch(url, allow)
    if url == ROOT:
        paragraphs = "".join(f"<p>Line {i}</p>" for i in range(40)).encode()
        return replace(response, body=response.body.replace(b"</main>", paragraphs + b"</main>"))
    return response


def check_knowledge(engine: Engine, vectors: VectorRepository, case: str) -> None:
    count = {"E2-A": 5, "E2-C": 5}.get(case, 3)
    with engine.connect() as db:
        org = db.execute(text("select id from organizations where name = 'Workspace A'")).scalar_one()

        def rows(sql: str):
            return db.execute(text(sql + " where org_id = :org"), {"org": org}).all()

        assert rows("select status from website_sources") == [("ready",)]
        assert sorted(rows("select status, url from website_pages")) == [
            ("ready", ROOT + suffix) for suffix in ("", "billing", "faq")
        ]
        attempts = [("completed", 1)] * (count - 1)
        if case == "E2-C":
            attempts[-1] = ("completed", 2)
            jobs = rows("select kind, details from ingestion_jobs")
            website_job, = [job for job in jobs if job.kind == "ingest_website"]
            assert website_job.details["urls"] == [ROOT + "billing"]
        assert sorted(rows("select status, attempts from ingestion_jobs")) == attempts
        assert rows("select status, chunk_count from documents") == [("ready", 1)] * count
        assert rows("select number, point_count from releases") == ([(1, 4)] if case == "E2-C" else [])
    draft = vectors.passages(org, Target.draft())
    assert len(draft) == count
    if case == "E2-C":
        assert vectors.passages(org, Target.of_release(1)) == [p for p in draft if p["filename"] != "disabled.md"]
