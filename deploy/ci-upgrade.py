"""Exercise the previous release's actual migrations in a disposable test schema."""
import os
import subprocess
import sys
from pathlib import Path

from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext

from app.models import Base
from tests.postgres import migrate, test_schema


def check_upgrade(previous: Path):
    with test_schema(initialize=False) as engine:
        env = dict(os.environ, DATABASE_URL=engine.url.render_as_string(hide_password=False), PYTHONPATH=".")
        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=previous, env=env, check=True)
        with engine.begin() as db:
            db.exec_driver_sql("""
                INSERT INTO organizations (id, name, created_at, updated_at)
                VALUES ('one', 'First', 't', 't'), ('two', 'Second', 't', 't')
            """)
        migrate(engine)
        with engine.connect() as db:
            assert compare_metadata(MigrationContext.configure(db), Base.metadata) == []
            assert db.exec_driver_sql("SELECT id, name FROM organizations ORDER BY id").all() == [
                ("one", "First"), ("two", "Second")
            ]


if __name__ == "__main__":
    check_upgrade(Path(sys.argv[1]))
