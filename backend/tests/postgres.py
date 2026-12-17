"""Give each test an isolated schema, including its own Alembic version table."""
import os
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy.schema import CreateSchema, DropSchema

from app.db.database import create_database_engine, postgres_url


def migrate(engine, *, downgrade=False):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        if downgrade:
            command.downgrade(config, "base")
        else:
            command.upgrade(config, "head")


def migrate_to(engine, revision, *, downgrade=False):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        (command.downgrade if downgrade else command.upgrade)(config, revision)


@contextmanager
def test_schema(*, initialize=True):
    value = os.getenv("TEST_DATABASE_URL")
    if not value:
        raise RuntimeError("Set TEST_DATABASE_URL to a disposable PostgreSQL database.")
    schema = "askbase_test_" + uuid4().hex
    admin = create_database_engine(value)
    url = postgres_url(value).update_query_dict({"options": f"-csearch_path={schema}"})
    engine = create_database_engine(url.render_as_string(hide_password=False))
    try:
        with admin.begin() as db:
            db.execute(CreateSchema(schema))
        try:
            if initialize:
                migrate(engine)
            yield engine
        finally:
            engine.dispose()
            with admin.begin() as db:
                db.execute(DropSchema(schema, cascade=True))
    finally:
        admin.dispose()
