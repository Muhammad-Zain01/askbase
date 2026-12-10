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
