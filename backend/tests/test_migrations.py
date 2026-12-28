"""The PostgreSQL baseline, startup gate, and state changes with competing writers."""
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from app.core.errors import ServiceError
from app.db.database import application_engine, postgres_url
from app.models import Base, Organization, User
from app.repositories.auth_repository import MemberRepository
from app.repositories.evaluation_repository import EvaluationRepository
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.version_repository import VersionRepository
from tests.postgres import migrate, migrate_to, test_schema as isolated_schema


def test_baseline_matches_models_and_round_trips():
    with isolated_schema(initialize=False) as engine:
        url = engine.url.render_as_string(hide_password=False)
        with pytest.raises(RuntimeError, match="upgrade head"):
            application_engine(url)
        migrate(engine)
        migrate(engine)
        with engine.connect() as db:
            assert compare_metadata(MigrationContext.configure(db), Base.metadata) == []
            assert {c["name"] for c in inspect(db).get_check_constraints("visitor_exchanges")} == {
                "ck_visitor_exchange_status", "ck_visitor_exchange_feedback", "ck_visitor_exchange_channel",
            }
            index = next(i for i in inspect(db).get_indexes("ingestion_jobs") if i["name"] == "uq_active_ingestion_job")
            assert index["unique"] and index["column_names"] == ["org_id", "kind", "target_id"]
            assert "postgresql_where" in index["dialect_options"]
        migrate(engine, downgrade=True)
        with engine.connect() as db:
            assert inspect(db).get_table_names() == ["alembic_version"]
        migrate(engine)
        application_engine(url).dispose()


def test_unrelated_schema_is_unchanged():
    with isolated_schema(initialize=False) as engine:
        with engine.begin() as db:
            db.exec_driver_sql("CREATE TABLE unrelated (id integer)")
        with pytest.raises(RuntimeError, match="non-empty"):
            migrate(engine)
        assert inspect(engine).get_table_names() == ["unrelated"]


def test_two_migration_processes_can_start_together():
    with isolated_schema(initialize=False) as engine:
        env = dict(os.environ, DATABASE_URL=engine.url.render_as_string(hide_password=False))
        processes = [subprocess.Popen(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=Path(__file__).resolve().parents[1], env=env,
        ) for _ in range(2)]
        assert [p.wait(timeout=45) for p in processes] == [0, 0]
        with engine.connect() as db:
            assert compare_metadata(MigrationContext.configure(db), Base.metadata) == []


@pytest.mark.parametrize("url", ["sqlite:///foo", "postgresql://user:private@host", "postgresql://host:bad/db"])
def test_invalid_urls_do_not_echo_credentials(url):
    with pytest.raises(ValueError) as error:
        postgres_url(url)
    assert "private" not in str(error.value)


def race(operation):
    barrier = Barrier(2)

    def run(index):
        barrier.wait(timeout=10)
        try:
            return operation(index)
        except ServiceError as error:
            return error.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        return list(pool.map(run, [0, 1]))


def test_first_owner_job_claims_and_version_numbers_are_serialized():
    with isolated_schema() as engine:
        organizations = OrganizationRepository(engine)
        results = race(lambda i: organizations.bootstrap(
            name="Owner", email=f"owner{i}@example.org", password_hash="test",
            organization_name="Example", encrypted_key="test",
            settings=dict(provider="openai", embedding_model="openai/text-embedding-3-small", chunk_size=500, chunk_overlap=10),
            assistant=dict(instructions="", top_k=5, history_retention_days=90),
        ))
        assert results.count(403) == 1
        org, = organizations.ids()
        jobs = IngestionJobRepository(engine)
        job_id, _ = jobs.submit_discovery(org, "https://example.org", 5)
        assert race(lambda _: jobs.claim(org, job_id)).count(None) == 1
        evaluations = EvaluationRepository(engine)
        evaluations.add_question(org, {"question": "How long?", "expects": "not_covered", "sources": [],
                                       "origin": "written", "status": "approved"})
        _, job_id = evaluations.create_run(org, "draft", "Draft", {})
        assert race(lambda _: evaluations.claim(org, job_id)).count(None) == 1

        versions = VersionRepository(engine)
        assert race(lambda _: versions.add(org, 1, 1, {}, {}, 1, "First", None)).count(409) == 1
        migrate(engine)
        with Session(engine) as session:
            owner, = session.scalars(select(User.id)).all()
            assert session.get(Organization, org).last_version_number == 1
        assert versions.next_number(org) == 2

        other = organizations.create("Second", owner, dict(provider="openai", embedding_model="openai/text-embedding-3-small",
                                     chunk_size=500, chunk_overlap=10), dict(instructions="", top_k=5,
                                     history_retention_days=90), "test")
        members = MemberRepository(engine)
        invitations = race(lambda i: members.add_account(
            [org, other["id"]][i], owner, "invite@example.org", "test",
        ))
        assert invitations.count(409) == 1
        assert sorted(len(members.members(key)) for key in (org, other["id"])) == [1, 2]


def test_draft_tools_upgrade_preserves_existing_web_policy():
    from alembic import command
    from alembic.config import Config
    from app.repositories.tool_repository import ToolRepository

    with isolated_schema(initialize=False) as engine:
        config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        with engine.begin() as db:
            config.attributes["connection"] = db
            command.upgrade(config, "pg_0001")
            db.exec_driver_sql("insert into organizations (id, name, created_at, updated_at) values ('a','A','now','now')")
            db.exec_driver_sql("insert into tool_settings (org_id, workspace_activity, visitor_activity, search_news)"
                               " values ('a', true, false, 'contextdev')")
        migrate(engine)
        policy = ToolRepository(engine).policy("a")
        assert policy["draft_switches"] == {} and policy["search_news"] == "contextdev"
        assert policy["instructions"] == {}


def test_connector_review_upgrade_keeps_assignments_and_tenant_keys():
    from alembic import command
    from alembic.config import Config

    with isolated_schema(initialize=False) as engine:
        config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        with engine.begin() as db:
            config.attributes["connection"] = db
            command.upgrade(config, "pg_0002")
            for org in ("a", "b"):
                db.exec_driver_sql(
                    "insert into organizations (id, name, created_at, updated_at) values (%s,%s,'now','now')", (org, org)
                )
                db.exec_driver_sql("""
                    insert into draft_connectors (org_id, id, kind, name, url, revision, definitions, enabled)
                    values (%s, 'same', 'mcp', 'Orders', 'https://example.org', %s, '{"lookup":{}}', '["lookup"]')
                """, (org, org * 32))
            # Past pg_0024 the original names are gone, so only pg_0023 can go back this far.
            for target in ("pg_0023", "pg_0002", "head"):
                if target != "pg_0002":
                    command.upgrade(config, target)
                else:
                    command.downgrade(config, target)
                for org in ("a", "b"):
                    saved = db.exec_driver_sql(
                        "select * from draft_connectors where org_id=%s and id='same'", (org,)
                    ).mappings().one()
                    names = {key: item.get("source", key) for key, item in saved["definitions"].items()}
                    assert saved["revision"] == org * 32 and [names[key] for key in saved["enabled"]] == ["lookup"]
                    if target != "pg_0002":
                        assert saved["changed"] == []


def test_version_pins_upgrade_follows_latest_and_renames_the_live_target():
    from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository
    from app.services.channel_service import ChannelService

    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0005")
        settings = ('{"provider":"openrouter","chat_model":"c","embedding_model":"e"}')
        tools = '{"knowledge": true, "web": [], "web_call_limit": 3, "operations": []}'
        with engine.begin() as db:
            db.exec_driver_sql("""
                INSERT INTO organizations (id,name,created_at,updated_at,last_version_number)
                  VALUES ('a','Alpha','t','t',5), ('b','Beta','t','t',2);
                INSERT INTO assistants (org_id,instructions,chat_model,top_k,published,show_sources,allowed_origins,
                  history_retention_days,updated_at) VALUES ('a','',NULL,5,true,true,'[]',30,'u'),
                  ('b','',NULL,5,true,true,'[]',30,'u');
                INSERT INTO chat_sessions (id,title,created_at,updated_at,org_id) VALUES ('s','t','t','t','a');
            """ + "".join(
                f"INSERT INTO versions (id,name,number,snapshot,settings,tools,point_count,created_at,org_id) "
                f"VALUES ('{org}{n}','{org}{n}',{n},{n},'{settings}','{tools}',1,'t','{org}');"
                for org, count in (("a", 5), ("b", 2)) for n in range(1, count + 1)
            ) + """
                INSERT INTO messages (id,session_id,position,role,content,citations,retrieval,created_at,org_id) VALUES
                  ('m1','s',1,'assistant','x','[]','{"requested_target":"live","target":"v4"}','t','a'),
                  ('m2','s',2,'assistant','x','[]','{"requested_target":"v2","target":"v2"}','t','a'),
                  ('m3','s',3,'assistant','x','[]','{"requested_target":"draft","target":"draft"}','t','a'),
                  ('m4','s',4,'user','x','[]',NULL,'t','a')
            """)
        migrate(engine)
        ids = {}
        with engine.connect() as db:
            for org, kind, channel_id in db.exec_driver_sql("SELECT org_id, kind, id FROM channels").all():
                ids[org, kind] = channel_id
        service = ChannelService(ChannelRepository(engine), ApiKeyRepository(engine), VersionRepository(engine), None, None, None,
                                 None, None, None, {}, "")
        with engine.connect() as db:
            assert db.exec_driver_sql("SELECT count(*) FROM channels WHERE version_pin IS NULL").scalar() == 6
            traces = dict(db.exec_driver_sql("SELECT id, retrieval FROM messages WHERE retrieval IS NOT NULL").all())
        assert traces["m1"] == {"requested_target": "latest", "target": "v4"}
        assert traces["m2"] == {"requested_target": "v2", "target": "v2"}
        assert traces["m3"] == {"requested_target": "draft", "target": "draft"}
        assert [service.resolve_version("a", ids["a", kind]) for kind in ("web", "widget", "api")] == [5, 5, 5]
        assert [service.resolve_version("b", ids["b", kind]) for kind in ("web", "widget", "api")] == [2, 2, 2]
        migrate_to(engine, "pg_0005", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("SELECT retrieval FROM messages WHERE id='m1'").scalar()["requested_target"] == "live"
        migrate(engine)


def test_supabase_upgrade_and_rollback_preserve_existing_connectors():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0006")
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('one','One','t','t');
                insert into draft_connectors (org_id,id,kind,name,url,revision,definitions,enabled,encrypted_token)
                values ('one','old','mcp','Old','https://example.invalid','rev','{}','[]','cipher')
            """)
        for revision in ["head", "pg_0006", "head"]:
            migrate_to(engine, revision, downgrade=revision == "pg_0006")
            with engine.connect() as db:
                assert db.exec_driver_sql("""
                    select revision, definitions, encrypted_token from draft_connectors where org_id='one' and id='old'
                """).one() == ("rev", {}, "cipher")
        migrate_to(engine, "pg_0023", downgrade=True)
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into draft_connectors (org_id,id,kind,name,url,revision,definitions,enabled,gateway)
                values ('one','new','supabase','New','https://example.invalid','rev','{}','[]','{}')
            """)
        with pytest.raises(RuntimeError, match="definitions remain"):
            migrate_to(engine, "pg_0006", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("select version_num from alembic_version").scalar() == "pg_0023"


def test_remote_upgrade_separates_identity_without_rewriting_pins():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0010")
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t'),('b','B','t','t');
                insert into draft_connectors (org_id,id,kind,name,url,revision,definitions,enabled,instructions)
                select id,'same','mcp','Server','https://example.invalid','old',
                       '{"find":{"digest":"a"},"Find":{"digest":"b"}}','["find"]','{"Find":"Caps"}' from organizations;
                insert into versions (id,name,number,snapshot,settings,tools,point_count,created_at,org_id)
                values ('v','v',1,1,'{}','{"operations":[{"connector_id":"same","name":"find","definition":{"digest":"a"}}]}',1,'t','a')
            """)
            before = db.exec_driver_sql("select tools::text from versions where org_id='a'").scalar()
        migrate_to(engine, "pg_0023")
        with engine.connect() as db:
            assert before == db.exec_driver_sql("select tools::text from versions where org_id='a'").scalar()
            ids = set()
            for org in ('a', 'b'):
                inventory, definitions, enabled, instructions, legacy = db.exec_driver_sql(
                    "select inventory, definitions, enabled, instructions, legacy from draft_connectors where org_id=%s",
                    (org,)).one()
                assert inventory == {"find": {"digest": "a"}, "Find": {"digest": "b"}}
                assert enabled == [legacy["find"]] and instructions == {legacy["Find"]: "Caps"}
                for name, identifier in legacy.items():
                    assert identifier not in ids and definitions[identifier]["source"] == name
                    assert definitions[identifier]["upstream"] == inventory[name]
                    ids.add(identifier)
            assert len(ids) == 4


def test_exchange_steps_upgrade_keeps_saved_answers():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0011")
        saved = "select id, answer, sources::text from visitor_exchanges order by id"
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t'),('b','B','t','t');
                insert into visitor_exchanges (id,org_id,conversation_id,version,question,answer,status,sources,
                                               channel_kind,created_at)
                select 'e' || id, id, 'c', 1, 'Q', 'A [1]', 'answered', '[{"filename":"policy.md"}]', 'web', 't'
                from organizations
            """)
            before = db.exec_driver_sql(saved).all()
        migrate(engine)
        with engine.connect() as db:
            assert db.exec_driver_sql(saved).all() == before
            assert db.exec_driver_sql("select steps from visitor_exchanges").scalars().all() == [[], []]
        migrate_to(engine, "pg_0011", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql(saved).all() == before


def test_company_lookup_upgrade_keeps_settings_and_refuses_to_drop_a_frozen_choice():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0013")
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t'),('b','B','t','t');
                insert into tool_settings (org_id,workspace_activity,visitor_activity,search_web) values ('a',true,false,'contextdev')
            """)
            before = db.exec_driver_sql("select org_id,search_web,web_call_limit from tool_settings").all()
        for revision in ("pg_0014", "pg_0013", "pg_0014"):
            migrate_to(engine, revision, downgrade=revision == "pg_0013")
            with engine.connect() as db:
                assert db.exec_driver_sql("select org_id,search_web,web_call_limit from tool_settings").all() == before
        with engine.connect() as db:
            assert db.exec_driver_sql("select lookup_company from tool_settings").scalar() is None
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into versions (id,name,number,snapshot,settings,tools,point_count,created_at,org_id)
                values ('v','One',1,1,'{}','{"knowledge":true,"web":["lookup_company"],"web_call_limit":3,"operations":[]}',0,'t','b')
            """)
        with pytest.raises(RuntimeError, match="company lookup"):
            migrate_to(engine, "pg_0013", downgrade=True)
        with engine.connect() as db:
            assert "lookup_company" in {column["name"] for column in inspect(db).get_columns("tool_settings")}


def test_dropping_the_visitor_choice_keeps_connections_and_a_rollback_opens_nothing():
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0020")
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t');
                insert into draft_connectors (org_id,id,kind,name,url,revision,definitions,enabled,visitor_tools)
                values ('a','one','twenty','Twenty','https://example.org','r','{}','["create_person"]','["create_person"]')
            """)
        for revision in ("pg_0021", "pg_0020", "pg_0021"):
            migrate_to(engine, revision, downgrade=revision == "pg_0020")
            with engine.connect() as db:
                assert db.exec_driver_sql("select id, enabled, revision from draft_connectors").one() == ("one", ["create_person"], "r")
                columns = {column["name"] for column in inspect(db).get_columns("draft_connectors")}
                assert ("visitor_tools" in columns) == (revision == "pg_0020")
                if revision == "pg_0020":
                    assert db.exec_driver_sql("select visitor_tools from draft_connectors").scalar() == []


def test_api_key_use_upgrade_keeps_keys_working_and_the_rollback_never_revives_one():
    from app.core.security import digest_of
    from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository
    from app.repositories.key_action_repository import KeyActionRepository
    from app.services.key_service import KeyService

    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0018")
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t');
                insert into users (id,email,name,password_hash,created_at) values ('u','u@example.com','U','h','t');
                insert into channels (id,org_id,kind,name,enabled,config,state,updated_at) values ('c','a','api','API',true,'{}','{}','t');
                insert into visitor_exchanges (id,org_id,conversation_id,version,question,answer,status,sources,channel_kind,created_at)
                values ('e','a','e',1,'Q','A','answered','[]','api','t')
            """)
            for name in ("old", "leaked"):
                db.exec_driver_sql("insert into api_keys (id,org_id,channel_id,name,prefix,digest,created_at) "
                                   "values (%s,'a','c',%s,'ab_',%s,'t')", (name, name, digest_of(name)))
        migrate(engine)
        keys = KeyService(ApiKeyRepository(engine), ChannelRepository(engine), KeyActionRepository(engine, 90))
        listed = {key.id: key for key in keys.list("a")}
        assert listed["old"].created_by is None and listed["old"].last_used_at is None
        assert keys.authenticate("old").channel_id == "c"
        assert {key.id: key.last_used_at for key in keys.list("a")}["old"] is not None
        keys.revoke("a", "u", "leaked", "c")
        migrate_to(engine, "pg_0018", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("select id, digest from api_keys").all() == [("old", digest_of("old"))]
            assert db.exec_driver_sql("select answer from visitor_exchanges").scalar() == "A"
        migrate(engine)


def test_workspace_key_upgrade_keeps_channel_keys_and_the_downgrade_drops_only_workspace_keys():
    from sqlalchemy.exc import IntegrityError

    from app.core.security import digest_of
    from app.repositories.channel_repository import ApiKeyRepository, ChannelRepository
    from app.repositories.key_action_repository import KeyActionRepository
    from app.services.key_service import KeyService

    key = "insert into api_keys (id,org_id,channel_id,name,prefix,digest,created_at) values (%s,'a','c',%s,'ab_',%s,'t')"
    agent = ("insert into api_keys (id,org_id,kind,permissions,expires_at,name,prefix,digest,created_at,created_by) "
             "values (%s,'a','workspace',%s,%s,'Agent','abw_',%s,'t','u')")
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0024")
        with engine.begin() as db:
            db.exec_driver_sql("""
                insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t');
                insert into users (id,email,name,password_hash,created_at) values ('u','u@example.com','U','h','t');
                insert into memberships (org_id,user_id,role,is_founder,created_at) values ('a','u','owner',true,'t');
                insert into channels (id,org_id,kind,name,enabled,config,state,updated_at) values ('c','a','api','API',true,'{}','{}','t')
            """)
            db.exec_driver_sql(key, ("old", "Old", digest_of("old")))
        keys = KeyService(ApiKeyRepository(engine), ChannelRepository(engine), KeyActionRepository(engine, 90))
        for upgrade in range(2):
            migrate(engine)
            assert keys.authenticate("old").channel_id == "c"
            with engine.begin() as db:
                # v0.4.0 can still run on this schema and knows nothing of the new columns.
                db.exec_driver_sql(key, (f"by-v040-{upgrade}", "New", digest_of(f"new-{upgrade}")))
                db.exec_driver_sql(agent, ("agent", '["dashboard.read"]', "9999", digest_of("agent")))
            assert keys.authenticate(f"new-{upgrade}").channel_id == "c"
            assert keys.authenticate_workspace("agent").org_id == "a"
            keys.actions.start("a", "agent", "update_channel", "Web chat: off")
            assert [item.status for item in keys.changes("a", "agent")] == ["started"]
            with pytest.raises(IntegrityError), engine.begin() as db:
                db.exec_driver_sql("update key_actions set status = 'other'")
            for expires in ("9999", None):
                with pytest.raises(IntegrityError), engine.begin() as db:
                    db.exec_driver_sql(agent, ("half", None, expires, "half"))
            with pytest.raises(IntegrityError), engine.begin() as db:
                db.exec_driver_sql("update api_keys set channel_id = null where id = 'old'")
            with engine.begin() as db:
                db.exec_driver_sql(agent, ("forever", '["dashboard.read"]', None, digest_of("forever")))
            assert keys.authenticate_workspace("forever").org_id == "a"
            migrate_to(engine, "pg_0026", downgrade=True)
            assert keys.authenticate_workspace("forever").org_id == "a"
            with pytest.raises(IntegrityError), engine.begin() as db:
                db.exec_driver_sql(agent, ("undated", '["x"]', None, "undated"))
            migrate_to(engine, "pg_0024", downgrade=True)
            with engine.connect() as db:
                assert "agent" not in db.exec_driver_sql("select id from api_keys").scalars().all()
        migrate(engine)
        assert {entry.id for entry in keys.list("a")} == {"old", "by-v040-0", "by-v040-1"}


def test_vapi_upgrade_keeps_conversations_and_the_downgrade_refuses_while_calls_remain():
    import pytest
    from sqlalchemy.exc import IntegrityError

    exchange = ("insert into visitor_exchanges (id,org_id,conversation_id,version,question,answer,status,sources,"
                "channel_kind,created_at) values (%s,'a',%s,1,'Q','A','answered','[]',%s,'t')")
    with isolated_schema(initialize=False) as engine:
        migrate_to(engine, "pg_0019")
        with engine.begin() as db:
            db.exec_driver_sql("insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t')")
            db.exec_driver_sql(exchange, ("old", "old", "web"))
        with pytest.raises(IntegrityError), engine.begin() as db:
            db.exec_driver_sql(exchange, ("call", "call", "vapi"))
        migrate(engine)
        with engine.begin() as db:
            assert db.exec_driver_sql("select answer, thread_key from visitor_exchanges").all() == [("A", None)]
            db.exec_driver_sql(exchange, ("call", "call", "vapi"))
        with pytest.raises(RuntimeError, match="Vapi channels or conversations remain"):
            migrate_to(engine, "pg_0019", downgrade=True)
        with engine.begin() as db:
            db.exec_driver_sql("delete from visitor_exchanges where id = 'call'")
        migrate_to(engine, "pg_0019", downgrade=True)
        with engine.connect() as db:
            assert db.exec_driver_sql("select id from visitor_exchanges").scalars().all() == ["old"]
        migrate(engine)


LEFTOVERS = {
    "action": """insert into supabase_actions (org_id,id,branch,message,proof,status,context,expires)
                 values ('a','x','b','m','p','open','{}',1)""",
    "preview": "insert into connector_previews (org_id,id,actor,encrypted,expires) values ('a','x','u','cipher',1)",
    "gateway": "update draft_connectors set gateway='{\"project\":\"p\"}'",
    "page": "update draft_connectors set metadata_page='{\"tables\":[]}'",
    "connection": "update draft_connectors set kind='supabase'",
}


def unused_state(db):
    columns = {column["name"] for column in inspect(db).get_columns("draft_connectors")}
    return ({"supabase_actions", "connector_previews"} & set(inspect(db).get_table_names())
            | {"inventory", "legacy", "scope", "generation", "suspended", "gateway", "metadata_page"} & columns)


def with_connector(engine):
    migrate_to(engine, "pg_0023")
    with engine.begin() as db:
        db.exec_driver_sql("""
            insert into organizations (id,name,created_at,updated_at) values ('a','A','t','t');
            insert into draft_connectors (org_id,id,kind,name,url,revision,definitions,enabled,instructions,encrypted_headers,gateway)
            values ('a','c','api','Orders','https://example.invalid','rev','{"request":{"digest":"d"}}','["request"]',
                    '{"request":"Ask first"}','cipher','null')
        """)


def test_unused_connector_state_is_dropped_and_connections_stay():
    saved = "select id, kind, revision, definitions, enabled, instructions, encrypted_headers from draft_connectors"
    with isolated_schema(initialize=False) as engine:
        with_connector(engine)
        with engine.connect() as db:
            before, full = db.exec_driver_sql(saved).all(), unused_state(db)
            assert len(full) == 9
        for revision in ("pg_0024", "pg_0023", "pg_0024"):
            migrate_to(engine, revision, downgrade=revision == "pg_0023")
            with engine.connect() as db:
                assert db.exec_driver_sql(saved).all() == before
                assert unused_state(db) == (full if revision == "pg_0023" else set())


@pytest.mark.parametrize("leftover", LEFTOVERS)
def test_old_supabase_data_stops_the_update_and_is_kept(leftover):
    with isolated_schema(initialize=False) as engine:
        with_connector(engine)
        with engine.begin() as db:
            db.exec_driver_sql(LEFTOVERS[leftover])
        with pytest.raises(RuntimeError, match="Nothing was changed"):
            migrate(engine)
        with engine.connect() as db:
            assert db.exec_driver_sql("select version_num from alembic_version").scalar() == "pg_0023"
            assert len(unused_state(db)) == 9
