from alembic import context
from sqlalchemy import inspect, text

from app.core.config import Settings
from app.db.database import create_database_engine
from app.models import Base


def run_migrations(connection):
    # Serialize the version check and all DDL, even before the version table exists.
    connection.execute(text("SELECT pg_advisory_xact_lock(hashtext('askbase.migrations'), hashtext(current_schema()))"))
    tables = set(inspect(connection).get_table_names())
    if tables - {"alembic_version"} and (
        "alembic_version" not in tables or not connection.scalar(text("SELECT version_num FROM alembic_version"))
    ):
        raise RuntimeError("Refusing to initialize a non-empty database. Choose a dedicated AskBase database.")
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    raise RuntimeError("Run migrations online against PostgreSQL.")
elif context.config.attributes.get("connection") is not None:
    run_migrations(context.config.attributes["connection"])
else:
    engine = create_database_engine(Settings.from_env().database_url)
    try:
        with engine.begin() as connection:
            run_migrations(connection)
    finally:
        engine.dispose()
