import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect

from app.db.database import create_database_engine, upgrade_database
from app.models import Base

ROOT = Path(__file__).resolve().parents[1]


class MigrationTests(unittest.TestCase):
    def test_existing_scraper_keeps_its_websites_and_restrictions(self):
        with TemporaryDirectory() as directory:
            engine = create_database_engine(Path(directory) / "rag.sqlite3")
            self.addCleanup(engine.dispose)
            config = Config(str(ROOT / "alembic.ini"))
            with engine.begin() as db:
                config.attributes["connection"] = db
                command.upgrade(config, "0006")
                db.exec_driver_sql("INSERT INTO organizations VALUES ('org', 'Org', 't', 't')")
                db.exec_driver_sql(
                    "INSERT INTO tool_connections VALUES ('org', 'firecrawl', 'encrypted', ?, 't', 1)",
                    ('["https://one.org", "https://two.org"]',),
                )
                db.exec_driver_sql("INSERT INTO tool_settings VALUES ('org', 1, 0, 'firecrawl')")
                command.upgrade(config, "head")
                policy = db.exec_driver_sql(
                    "SELECT scraper, search_web, search_news, map_site, crawl_site, research_web, web_call_limit "
                    "FROM tool_settings WHERE org_id = 'org'"
                ).one()
                self.assertEqual(tuple(policy), ("firecrawl", None, None, None, None, None, 3))
                row = db.exec_driver_sql(
                    "SELECT origins, restrict_websites, verified FROM tool_connections WHERE org_id = 'org'"
                ).one()
                self.assertEqual(tuple(row), ("https://one.org,https://two.org", 1, 1))
                command.downgrade(config, "0006")
                self.assertEqual(db.exec_driver_sql(
                    "SELECT origins FROM tool_connections WHERE org_id = 'org'"
                ).scalar(), '["https://one.org", "https://two.org"]')

    def test_fresh_database_matches_models_and_downgrade_round_trips(self):
        with TemporaryDirectory() as directory:
            engine = create_database_engine(Path(directory) / "rag.sqlite3")
            try:
                upgrade_database(engine)
                upgrade_database(engine)
                with engine.connect() as connection:
                    self.assertEqual(compare_metadata(MigrationContext.configure(connection), Base.metadata), [])
                    checks = inspect(connection).get_check_constraints("visitor_exchanges")
                    self.assertEqual({check["name"] for check in checks},
                                     {"ck_visitor_exchange_status", "ck_visitor_exchange_feedback"})
                config = Config(str(ROOT / "alembic.ini"))
                with engine.begin() as connection:
                    config.attributes["connection"] = connection
                    command.downgrade(config, "base")
                upgrade_database(engine)
                with engine.connect() as connection:
                    self.assertEqual(compare_metadata(MigrationContext.configure(connection), Base.metadata), [])
            finally:
                engine.dispose()

    def test_existing_release_numbers_are_preserved_per_organization(self):
        with TemporaryDirectory() as directory:
            engine = create_database_engine(Path(directory) / "rag.sqlite3")
            self.addCleanup(engine.dispose)
            config = Config(str(ROOT / "alembic.ini"))
            with engine.begin() as db:
                config.attributes["connection"] = db
                command.upgrade(config, "0007")
                for org in ("one", "two", "empty"):
                    db.exec_driver_sql("INSERT INTO organizations (id, name, created_at, updated_at) VALUES (?, ?, 't', 't')", (org, org))
                for org, number in (("one", 4), ("one", 6), ("two", 3)):
                    db.exec_driver_sql(
                        "INSERT INTO releases (id, org_id, number, settings, point_count, created_at) VALUES (?, ?, ?, '{}', 1, 't')",
                        (f"{org}-{number}", org, number),
                    )
                command.upgrade(config, "head")
                for org, expected in (("one", 6), ("two", 3), ("empty", 0)):
                    self.assertEqual(db.exec_driver_sql(
                        "SELECT last_release_number FROM organizations WHERE id = ?", (org,),
                    ).scalar(), expected)
                self.assertIsNone(db.exec_driver_sql(
                    "SELECT name FROM releases WHERE org_id = 'one' AND number = 6"
                ).scalar_one())
