"""Hybrid search against a real Qdrant. The fake provider returns the same embedding for every text, so only
keywords can put the right passage first."""
from sqlalchemy import text

from app.core.sparse_text import encode_passage, encode_query, terms
from app.repositories.vector_repository import Target
from app.schemas.settings import PipelineSettings
from tests.postgres import migrate, test_schema as isolated_schema
from tests.support import AppTestCase, chat_result, org_setup


def test_terms_keep_codes_and_drop_question_words():
    assert terms("What is the price of AB-1204?") == ["price", "ab-1204", "ab", "1204"]
    assert terms("قیمت Straße") == ["قیمت", "strasse"]
    assert encode_query("what is it?") == {} == encode_passage("")
    assert encode_query("AB-1204").keys() <= encode_passage("Part ab-1204, in stock.").keys()
    # Stable across processes: stored passages must match queries made later.
    assert list(encode_query("refund")) == list(encode_passage("Refund"))
    once, twice = encode_passage("refund"), encode_passage("refund refund")
    assert next(iter(twice.values())) > next(iter(once.values()))


def test_a_populated_database_upgrades_and_stays_semantic():
    with isolated_schema(initialize=False) as engine:
        migrate(engine, to="pg_0001")
        with engine.begin() as db:
            db.execute(text("INSERT INTO organizations (id, name, created_at, updated_at) VALUES ('o', 'Acme', 'x', 'x')"))
            db.execute(text("INSERT INTO organization_settings (org_id, provider, embedding_model, chunk_size, "
                            "chunk_overlap, updated_at) VALUES ('o', 'openai', 'm', 900, 90, 'x')"))
        migrate(engine)
        with engine.connect() as db:
            assert db.execute(text("SELECT chunk_size, search_mode FROM organization_settings")).all() == [(900, "semantic")]


class HybridSearchTests(AppTestCase):
    def fill(self, org_id=None):
        for number in range(1, 9):
            self.upload(f"part-{number}.md", f"Part AB-120{number} is kept in stock.".encode(), org_id=org_id)

    def ask(self, question, target="draft"):
        return chat_result(self.client.post(f"{self.base}/chat", json={"question": question, "target": target}))

    def change_mode(self, mode):
        response = self.client.patch(f"{self.base}/settings", json={"search_mode": mode})
        self.assertEqual(response.status_code, 200, response.text)
        job = next(job for job in self.client.get(f"{self.base}/jobs").json()
                   if job["kind"] == "reindex_draft" and job["status"] == "queued")
        self.services.ingestion_jobs.execute(self.org_id, job["id"])

    def test_new_organizations_rank_an_exact_code_first(self):
        self.assertEqual(self.client.get(f"{self.base}/settings").json()["search_mode"], "hybrid")
        self.fill()
        for number in (2, 7):
            answer = self.ask(f"Where is AB-120{number}?")
            self.assertEqual(answer["citations"][0]["filename"], f"part-{number}.md")
            self.assertAlmostEqual(answer["citations"][0]["score"], 1.0, places=4)
        # Nothing to match on: meaning alone still answers.
        self.assertEqual(self.ask("what is it?")["status"], "answered")

    def test_changing_the_mode_rebuilds_and_releases_keep_theirs(self):
        self.fill()
        self.assertEqual(self.client.post(f"{self.base}/releases", json={}).status_code, 201)
        self.change_mode("semantic")
        self.assertFalse(self.db.get_collection(self.draft).config.params.sparse_vectors)
        self.assertEqual(self.db.count(self.draft).count, 8)
        self.assertEqual(self.ask("Where is AB-1207?")["status"], "answered")
        second = self.client.post(f"{self.base}/releases", json={})
        self.assertEqual(second.json()["settings"]["search_mode"], "semantic")
        self.assertEqual(self.ask("Where is AB-1207?", "r1")["citations"][0]["filename"], "part-7.md")
        self.assertEqual(self.ask("Where is AB-1207?", "live")["status"], "answered")
        self.change_mode("hybrid")
        self.assertEqual(self.ask("Where is AB-1207?")["citations"][0]["filename"], "part-7.md")

    def test_keywords_respect_the_document_and_the_organization(self):
        self.fill()
        other = self.create_org("Other")
        self.upload("theirs.md", b"Part AB-1207 is secret.", org_id=other)
        vector = [1.0] + [0.0] * 1535
        search = self.services.vectors.search
        mine = search(self.org_id, Target.draft(), vector, 20, keywords="AB-1207")
        self.assertEqual((len(mine), mine[0].filename), (8, "part-7.md"))
        self.assertNotIn("theirs.md", [item.filename for item in mine])
        only = search(self.org_id, Target.draft(), vector, 20, mine[-1].document_id, keywords="AB-1207")
        self.assertEqual([item.document_id for item in only], [mine[-1].document_id])

    def test_invalid_modes_and_old_snapshots(self):
        for value in ("keyword", None):
            self.assertEqual(self.client.patch(f"{self.base}/settings", json={"search_mode": value}).status_code, 422)
        self.assertEqual(self.client.post("/api/v1/orgs", json=org_setup("X", search_mode="other")).status_code, 422)
        current = self.services.settings.draft_pipeline(self.org_id).model_dump()
        del current["search_mode"]
        self.assertEqual(PipelineSettings(**current).search_mode, "semantic")
