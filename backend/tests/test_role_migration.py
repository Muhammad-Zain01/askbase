"""The upgrade must work without reading keys or sending a provider request."""
from pathlib import Path

import os
from contextlib import closing
from uuid import uuid4

import pytest
from qdrant_client import QdrantClient
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.repositories.vector_repository import Target, VectorRepository
from app.schemas.rag import StoredPassage
from app.schemas.model_roles import EmbeddingProfile
from tests.postgres import test_schema as isolated_schema

MODEL = "openai/text-embedding-3-small"


def upgrade(engine, revision="head", *, reverse=False):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    with engine.begin() as db:
        config.attributes["connection"] = db
        (command.downgrade if reverse else command.upgrade)(config, revision)


def populate(engine, org="a"):
    upgrade(engine, "pg_0004")
    with engine.begin() as db:
        db.exec_driver_sql("""
            INSERT INTO organizations (id,name,created_at,updated_at,last_release_number)
            VALUES ('a','Alpha','t','t',2), ('b','Beta','t','t',0);
            INSERT INTO organization_settings VALUES
              ('a','openai','openai/chat','openai/text-embedding-3-small',500,20,'t'),
              ('b','openrouter','other/chat','openai/text-embedding-3-large',500,20,'t');
            INSERT INTO provider_credentials VALUES
              ('a','openai','cipher1'), ('a','openrouter','cipher2'), ('b','openrouter','cipher3');
            INSERT INTO evaluation_settings VALUES
              ('a','{"generator_model":"other/incompatible","judge_model":"openai/custom","timeout":40}');
            INSERT INTO releases VALUES
              ('r1',NULL,1,'{"provider":"openrouter","chat_model":"other/old","embedding_model":"openai/text-embedding-3-small"}',3,'t','a'),
              ('r2',NULL,2,'{"provider":"openai","chat_model":"openai/new","embedding_model":"openai/text-embedding-3-large"}',9,'t','a');
            INSERT INTO evaluation_datasets VALUES ('d','doc','name',1,'ready','{}',
              '{"provider":"openrouter","generator_model":"other/old","embedding_model":"openai/text-embedding-3-small"}','t','a');
            INSERT INTO evaluation_runs VALUES
              ('past','d','doc',1,'all','completed',
              '{"provider":"openai","judge_model":"openai/custom","prompt_hash":"p","rag":{"provider":"openrouter",
               "chat_model":"other/old","embedding_model":"openai/text-embedding-3-small"}}',
               '[{"dataset_id":"d"}]','{}','{"score":0.5}','t','a');
            INSERT INTO evaluation_runs SELECT 'future',dataset_id,document_id,revision,scope,'queued',
              config,cases,corpus,'{}',created_at,org_id FROM evaluation_runs WHERE org_id='a';
            INSERT INTO evaluation_jobs VALUES ('j','run','future','queued',0,1,0,NULL,'t',NULL,'a')
        """.replace("'a'", "'" + org + "'"))


def test_upgrade_preserves_frozen_selections_and_credential_ownership():
    with isolated_schema(initialize=False) as engine:
        populate(engine)
        upgrade(engine)
        with engine.connect() as db:
            query = db.exec_driver_sql
            assert query("SELECT * FROM alembic_version").scalar() == "pg_0005"
            assert query("SELECT org_id,provider,slot,encrypted_key FROM provider_credentials ORDER BY 1,2").all() == [
                ("a", "openai", "primary", "cipher1"), ("a", "openrouter", "primary", "cipher2"),
                ("b", "openrouter", "primary", "cipher3")]
            assert query("SELECT org_id,embedding_provider,embedding_slot,updated_at FROM organization_settings ORDER BY 1").all() == [
                ("a", "openai", "primary", "t"), ("b", "openrouter", "primary", "t")]
            first, second = query("SELECT values FROM evaluation_settings ORDER BY org_id").scalars()
            assert first["generator_model"] == "openai/gpt-5-mini" and first["judge_model"] == "openai/custom"
            assert first["timeout"] == 40 and first["judge_provider"] == "openai"
            assert second["generator_provider"] == second["judge_provider"] == "openrouter"
            old, new = query("SELECT settings FROM releases WHERE org_id='a' ORDER BY number").scalars()
            assert old["embedding_profile"] == EmbeddingProfile.resolve("openrouter", MODEL).model_dump()
            assert new["embedding_profile"]["dimensions"] == 3072
            assert query("SELECT number,point_count,created_at FROM releases WHERE org_id='a' ORDER BY 1").all() == [
                (1, 3, "t"), (2, 9, "t")]
            dataset = query("SELECT config FROM evaluation_datasets WHERE org_id='a'").scalar()
            assert dataset["generator_provider"] == "openrouter"
            assert dataset["embedding_profile"] == old["embedding_profile"]
            for status, config, summary in query("SELECT status,config,summary FROM evaluation_runs WHERE org_id='a'"):
                assert config["rag"]["embedding_profile"] == old["embedding_profile"]
                assert config["generators"] == [{"provider": "openrouter", "model": "other/old"}]
                assert config["judge_provider"] == "openai" and config["prompt_hash"] == "p"
                assert summary == ({"score": 0.5} if status == "completed" else {})
            assert query("SELECT status,target_id FROM evaluation_jobs WHERE org_id='a'").one() == ("queued", "future")
        with pytest.raises(IntegrityError), engine.begin() as db:
            db.execute(text("UPDATE organization_settings SET embedding_provider='openai' WHERE org_id='b'"))
        with engine.begin() as db:
            db.exec_driver_sql("INSERT INTO provider_credentials (org_id,provider,slot,encrypted_key) VALUES ('a','openai','embedding','split')")
        with pytest.raises(IntegrityError), engine.begin() as db:
            db.exec_driver_sql("UPDATE organization_settings SET embedding_provider='openrouter',embedding_slot='embedding' WHERE org_id='a'")
        with pytest.raises(RuntimeError, match="restore"):
            upgrade(engine, "pg_0004", reverse=True)


def test_ambiguous_frozen_run_rolls_back_the_whole_upgrade():
    with isolated_schema(initialize=False) as engine:
        populate(engine)
        with engine.begin() as db:
            db.exec_driver_sql("UPDATE evaluation_runs SET config='{}' WHERE org_id='a' AND id='future'")
        with pytest.raises(RuntimeError, match="ambiguous"):
            upgrade(engine)
        with engine.connect() as db:
            assert db.exec_driver_sql("SELECT * FROM alembic_version").scalar() == "pg_0004"
            assert "embedding_profile" not in db.exec_driver_sql("SELECT settings FROM releases WHERE org_id='a'").scalar()
            assert db.exec_driver_sql("SELECT count(*) FROM provider_credentials").scalar() == 3


def test_rolled_back_alias_and_immutable_vectors_survive_upgrade(tmp_path):
    org = uuid4().hex
    with isolated_schema(initialize=False) as engine, closing(QdrantClient(
            url=os.environ["TEST_QDRANT_URL"], check_compatibility=False)) as client:
        populate(engine, org)
        vectors = VectorRepository(client, tmp_path, 10)
        targets = [Target.of_release(1), Target.of_release(2), Target.live()]

        def manifest():
            return vectors.live_number(org), [vectors.passages(org, target) for target in targets]

        try:
            for number, count, dimensions in [(1, 3, 1536), (2, 9, 3072)]:
                vectors.reset_draft(org)
                passages = [StoredPassage(filename="a.txt", text=f"Version {number}", page=1, chunk=i,
                                          chunk_size=500, chunk_overlap=20) for i in range(1, count + 1)]
                vectors.store(org, dimensions, "document", passages, [[1.] + [0.] * (dimensions - 1)] * count)
                assert vectors.publish(org, number) == count
                vectors.set_live(org, number)
            vectors.set_live(org, 1)
            before = manifest()
            assert before[0] == 1 and list(map(len, before[1])) == [3, 9, 3]
            upgrade(engine)
            assert manifest() == before
            with engine.connect() as db:
                for table in ("ingestion_jobs", "usage_attempts"):
                    assert db.scalar(text(f"SELECT count(*) FROM {table} WHERE org_id=:org"), {"org": org}) == 0
        finally:
            vectors.clear_live(org)
            for number in (1, 2):
                if vectors.release_exists(org, number):
                    vectors.delete_release(org, number)
            vectors.reset_draft(org)
