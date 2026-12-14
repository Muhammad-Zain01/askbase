from pathlib import Path

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, URL, create_engine, make_url
from sqlalchemy.exc import ArgumentError


def postgres_url(value: str) -> URL:
    try:
        url = make_url(value)
    except (ArgumentError, ValueError):
        raise ValueError("Invalid DATABASE_URL. Provide a PostgreSQL connection URL.") from None
    if url.drivername not in {"postgresql", "postgresql+psycopg"} or not url.database:
        raise ValueError("DATABASE_URL must specify a PostgreSQL database.")
    return url.set(drivername="postgresql+psycopg")


def create_database_engine(database_url: str) -> Engine:
    return create_engine(
        postgres_url(database_url), pool_pre_ping=True, pool_size=5, max_overflow=10,
        connect_args={"connect_timeout": 10}, hide_parameters=True,
    )


def application_engine(database_url: str) -> Engine:
    """Refuse to serve an uninitialized or out-of-date database. Only Alembic writes DDL."""
    engine = create_database_engine(database_url)
    try:
        config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
        head = ScriptDirectory.from_config(config).get_current_head()
        with engine.connect() as connection:
            if MigrationContext.configure(connection).get_current_revision() != head:
                raise RuntimeError("AskBase database is not up to date. Run alembic upgrade head.")
    except Exception:
        engine.dispose()
        raise
    return engine
