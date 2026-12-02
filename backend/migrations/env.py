from alembic import context

from app.core.config import Settings
from app.db.database import create_database_engine
from app.models import Base

config = context.config


def run_migrations(connection):
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        render_as_batch=True,
        compare_type=True,
        compare_server_default=True,
    )
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    raise RuntimeError("Run migrations online so existing SQLite tables can be validated.")
elif config.attributes.get("connection") is not None:
    run_migrations(config.attributes["connection"])
else:
    settings = Settings.from_env()
    engine = create_database_engine(settings.data_dir / "rag.sqlite3")
    try:
        with engine.connect().execution_options(sqlite_immediate=True) as connection:
            with connection.begin():
                run_migrations(connection)
    finally:
        engine.dispose()
