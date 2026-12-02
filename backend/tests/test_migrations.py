import runpy
import sqlite3
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext

from app.db.database import create_database_engine, upgrade_database
from app.models.document import Base


ROOT = Path(__file__).resolve().parents[1]


class MigrationTests(unittest.TestCase):
    def test_legacy_rows_survive_upgrade_and_schema_matches_models(self):
        schema = runpy.run_path(str(ROOT / "migrations/versions/0001_document_storage.py"))["SCHEMA"]
        with TemporaryDirectory() as directory:
            path = Path(directory) / "rag.sqlite3"
            with sqlite3.connect(path) as connection:
                connection.executescript(schema)
                connection.execute(
                    """INSERT INTO documents VALUES
                    ('doc', 'a.txt', 'hash', 'uploads/a.txt', 3, 'ready', 2, NULL, 'before', 'before')"""
                )
                connection.execute(
                    """INSERT INTO ingestion_attempts VALUES
                    ('attempt', 'doc', 1, 'succeeded', 'before', 'after', NULL)"""
                )
            engine = create_database_engine(path)
            try:
                upgrade_database(engine)
                upgrade_database(engine)
                with engine.connect() as connection:
                    self.assertEqual(connection.exec_driver_sql("SELECT filename FROM documents").scalar(), "a.txt")
                    self.assertEqual(connection.exec_driver_sql("SELECT id FROM ingestion_attempts").scalar(), "attempt")
                    self.assertEqual(connection.exec_driver_sql("SELECT version_num FROM alembic_version").scalar(), "0008")
                    self.assertEqual(compare_metadata(MigrationContext.configure(connection), Base.metadata), [])
                    connection.exec_driver_sql("DELETE FROM documents WHERE id='doc'")
                    self.assertEqual(connection.exec_driver_sql("SELECT COUNT(*) FROM ingestion_attempts").scalar(), 0)
            finally:
                engine.dispose()

    def test_fresh_database_and_downgrade_round_trip(self):
        with TemporaryDirectory() as directory:
            engine = create_database_engine(Path(directory) / "rag.sqlite3")
            try:
                upgrade_database(engine)
                config = Config(str(ROOT / "alembic.ini"))
                with engine.begin() as connection:
                    config.attributes["connection"] = connection
                    command.downgrade(config, "base")
                upgrade_database(engine)
                with engine.connect() as connection:
                    self.assertEqual(compare_metadata(MigrationContext.configure(connection), Base.metadata), [])
            finally:
                engine.dispose()

    def test_case_positions_are_filled_in_for_existing_cases_in_insertion_order(self):
        with TemporaryDirectory() as directory:
            engine = create_database_engine(Path(directory) / "rag.sqlite3")
            try:
                config = Config(str(ROOT / "alembic.ini"))
                config.set_main_option("script_location", str(ROOT / "migrations"))
                with engine.begin() as connection:
                    config.attributes["connection"] = connection
                    command.upgrade(config, "0004")
                    connection.exec_driver_sql("INSERT INTO evaluation_datasets VALUES ('d', 'doc', 'n', 1, 'ready', '{}', '{}', 'now')")
                    for case_id in ("zz", "aa", "mm"):
                        connection.exec_driver_sql("INSERT INTO evaluation_cases VALUES (?, 'd', 'q', 'a', '[]', 'answer', 'pending')", (case_id,))
                upgrade_database(engine)
                with engine.connect() as connection:
                    ordered = connection.exec_driver_sql("SELECT id FROM evaluation_cases ORDER BY position, id").scalars().all()
                    self.assertEqual(ordered, ["zz", "aa", "mm"])
            finally:
                engine.dispose()
