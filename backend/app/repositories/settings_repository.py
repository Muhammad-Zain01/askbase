from datetime import datetime, timezone
from sqlalchemy.orm import Session
from app.models.settings import AppSettings
from app.core.errors import ServiceError


class SettingsRepository:
    def __init__(self, engine, defaults):
        self.engine = engine
        with engine.connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as db, db.begin():
                if db.get(AppSettings, 1) is None:
                    db.add(AppSettings(id=1, chat_model=None, chunk_size=defaults.chunk_size,
                        chunk_overlap=defaults.chunk_overlap, updated_at=datetime.now(timezone.utc).isoformat()))

    @staticmethod
    def serialize(row):
        return {key: getattr(row, key) for key in ("chat_model", "chunk_size", "chunk_overlap", "updated_at")}

    def get(self):
        with Session(self.engine) as db:
            return self.serialize(db.get(AppSettings, 1))

    def update(self, changes):
        with self.engine.connect().execution_options(sqlite_immediate=True) as connection:
            with Session(connection) as db, db.begin():
                row = db.get(AppSettings, 1)
                size = changes.get("chunk_size", row.chunk_size)
                overlap = changes.get("chunk_overlap", row.chunk_overlap)
                if overlap >= size:
                    raise ServiceError(422, "Chunk overlap must be smaller than chunk size.")
                for key, value in changes.items():
                    setattr(row, key, value)
                row.updated_at = datetime.now(timezone.utc).isoformat()
                return self.serialize(row)
