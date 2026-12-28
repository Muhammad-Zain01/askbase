"""The update to questions with good answers, on a populated 0.4.0 database with two organizations."""
import json

import pytest
from sqlalchemy import inspect

from tests.postgres import migrate, migrate_to, test_schema as isolated_schema

BEFORE = "pg_0027"
PROFILE = {"embedding_profile": {"provider": "openrouter"}}
QUOTE = {"text": "Returns are accepted within 30 days.", "page": 2, "chunk": 1, "relevance": 2}
TABLES = {"evaluation_questions", "evaluation_runs", "evaluation_results", "evaluation_jobs", "evaluation_settings"}


def populate(db, *, job="completed"):
    run = db.exec_driver_sql
    for org in "ab":
        run("insert into organizations (id,name,created_at,updated_at) values (%s,%s,'t','t')", (org, org))
        run("insert into evaluation_settings (org_id, values) values (%s,%s)", (org, json.dumps({
            "generator_provider": "openrouter", "generator_model": "writer/model",
            "judge_provider": "openai", "judge_model": f"openai/judge-{org}", "question_count": 25})))
        for name, config, day in (("generated", PROFILE, 2), ("manual", {}, 1)):
            run("insert into evaluation_datasets (id,document_id,name,revision,status,source,config,created_at,org_id) "
                "values (%s,'doc',%s,1,'ready',%s,%s,%s,%s)",
                (f"{org}-{name}", name, json.dumps({"filename": f"{org}.pdf"}), json.dumps(config),
                 f"2026-12-0{day}T10:00:00.000005+00:00", org))
        for position, (name, dataset, kind, status) in enumerate((
                ("approved", "generated", "answer", "approved"), ("pending", "generated", "answer", "pending"),
                ("rejected", "generated", "answer", "rejected"), ("greeting", "manual", "greeting", "approved"),
                ("missing", "manual", "unanswerable", "approved"), ("asked", "manual", "answer", "pending")), 1):
            run("insert into evaluation_cases (id,dataset_id,question,reference_answer,evidence,kind,review_status,position,org_id) "
                "values (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (f"{org}-{name}", f"{org}-{dataset}", f"{name}?", f"{name}!", json.dumps([QUOTE]), kind, status, position, org))
        for name in ("asked", "rejected"):
            run("insert into visitor_exchanges (id,org_id,conversation_id,version,question,answer,status,sources,channel_kind,"
                "created_at,promoted_case_id) values (%s,%s,'c',1,'Q','A','answered','[]','web','t',%s)",
                (f"{org}-{name}-exchange", org, f"{org}-{name}"))
        run("insert into evaluation_runs (id,dataset_id,document_id,revision,scope,status,config,cases,corpus,summary,created_at,org_id) "
            "values (%s,%s,'doc',1,'library','completed','{}','[]','[]','{}','t',%s)", (f"{org}-run", f"{org}-generated", org))
        run("insert into evaluation_results (id,run_id,case_id,status,data,org_id) values (%s,%s,'x','completed','{}',%s)",
            (f"{org}-result", f"{org}-run", org))
    run("insert into evaluation_jobs (id,kind,target_id,status,completed,total,attempts,created_at,org_id) "
        "values ('job','evaluate','b-run',%s,0,1,1,'t','b')", (job,))


def test_questions_links_and_the_judge_are_kept_and_nothing_else():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, BEFORE)
        with engine.begin() as db:
            populate(db)
        migrate(engine)
        with engine.connect() as db:
            query = db.exec_driver_sql
            assert {name for name in inspect(db).get_table_names() if name.startswith("evaluation_")} == TABLES
            for org in "ab":
                rows = query("select id, question, expects, good_answer, bad_answer, origin, status from evaluation_questions "
                             "where org_id = %s order by created_at", (org,)).all()
                assert rows == [
                    (f"{org}-greeting", "greeting?", "answer", "greeting!", None, "written", "approved"),
                    (f"{org}-missing", "missing?", "not_covered", None, None, "written", "approved"),
                    (f"{org}-asked", "asked?", "answer", "asked!", None, "conversation", "pending"),
                    (f"{org}-approved", "approved?", "answer", "approved!", None, "generated", "approved"),
                    (f"{org}-pending", "pending?", "answer", "pending!", None, "generated", "pending")]
                sources = dict(query("select id, sources from evaluation_questions where org_id = %s", (org,)).all())
                assert sources.pop(f"{org}-missing") == []
                assert all(value == [{"filename": f"{org}.pdf", "page": 2, "quote": QUOTE["text"]}] for value in sources.values())
                assert query("select id, evaluation_question_id from visitor_exchanges where org_id = %s order by id", (org,)).all() == [
                    (f"{org}-asked-exchange", f"{org}-asked"), (f"{org}-rejected-exchange", None)]
                assert query("select provider, model from evaluation_settings where org_id = %s", (org,)).one() == ("openai", f"openai/judge-{org}")
            assert query("select created_at from evaluation_questions where id = 'a-approved'").scalar() == "2026-12-02T10:00:00.000006+00:00"
            for table in ("evaluation_runs", "evaluation_results", "evaluation_jobs"):
                assert query(f"select count(*) from {table}").scalar() == 0


def test_a_website_page_is_a_source_by_its_title_or_address():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, BEFORE)
        with engine.begin() as db:
            populate(db)
            db.exec_driver_sql("insert into website_sources (id,org_id,url,mode,page_limit,status,truncated,created_at) "
                               "values ('site','a','https://a.example','single',2,'ready',false,'t')")
            for name, title in (("generated", "Returns"), ("manual", None)):
                db.exec_driver_sql("insert into website_pages (id,org_id,source_id,url,title,status,chunks) "
                                   "values (%s,'a','site',%s,%s,'ready',1)", (name, f"https://a.example/{name}", title))
                db.exec_driver_sql("update evaluation_datasets set document_id = %s where name = %s", (name, name))
        migrate(engine)
        with engine.connect() as db:
            names = {key: sources[0]["filename"] for key, sources in db.exec_driver_sql(
                "select id, sources from evaluation_questions where sources::text <> '[]'")}
        # The other organization has no such page, so its own file name stays.
        assert names == {"a-approved": "Returns", "a-pending": "Returns", "a-greeting": "https://a.example/manual",
                         "a-asked": "https://a.example/manual", **{f"b-{name}": "b.pdf" for name in
                                                                ("approved", "pending", "greeting", "asked")}}


@pytest.mark.parametrize("status", ["queued", "running"])
def test_an_active_job_stops_the_update_and_nothing_changes(status):
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, BEFORE)
        with engine.begin() as db:
            populate(db, job=status)
        with pytest.raises(RuntimeError, match="Nothing was changed"):
            migrate(engine)
        with engine.connect() as db:
            query = db.exec_driver_sql
            assert query("select version_num from alembic_version").scalar() == BEFORE
            counts = [query(f"select count(*) from evaluation_{name}").scalar()
                      for name in ("cases", "datasets", "runs", "results", "jobs", "settings")]
            assert counts == [12, 4, 2, 2, 1, 2]


def test_going_back_needs_no_questions_and_restores_the_old_tables():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, BEFORE)
        with engine.connect() as db:
            earlier = {name: [(c["name"], str(c["type"]), c["nullable"]) for c in inspect(db).get_columns(name)]
                       for name in inspect(db).get_table_names()}
        with engine.begin() as db:
            populate(db)
        migrate(engine)
        with pytest.raises(RuntimeError, match="backup"):
            migrate_to(engine, BEFORE, downgrade=True)
        with engine.begin() as db:
            db.exec_driver_sql("delete from evaluation_questions")
        migrate_to(engine, BEFORE, downgrade=True)
        with engine.connect() as db:
            restored = {name: [(c["name"], str(c["type"]), c["nullable"]) for c in inspect(db).get_columns(name)]
                        for name in inspect(db).get_table_names()}
            assert {name: sorted(columns) for name, columns in restored.items()} == {
                name: sorted(columns) for name, columns in earlier.items()}
            values = db.exec_driver_sql("select values from evaluation_settings where org_id = 'a'").scalar()
            assert (values["judge_provider"], values["judge_model"], values["generator_model"]) == ("openai", "openai/judge-a", "openai/judge-a")
        migrate(engine)
