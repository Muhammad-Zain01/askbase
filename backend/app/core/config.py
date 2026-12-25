import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import URL

from app.schemas.observability import exact_origin


# The embedding models an organization can choose, with the length of the vectors each one returns. The draft
# collection is created with that length, so a model can only be used with the dimension listed here.
EMBEDDING_MODELS = {
    "openai/text-embedding-3-small": 1536,
    "openai/text-embedding-3-large": 3072,
}


@dataclass(frozen=True)
class Settings:
    database_url: str = field(repr=False)
    qdrant_url: str = "http://127.0.0.1:6333"
    redis_url: str = field(default="redis://127.0.0.1:6380/0", repr=False)
    embedding_model: str = "openai/text-embedding-3-small"
    max_file_size: int = 2 * 1024 * 1024
    max_chunks: int = 256
    chunk_size: int = 1000
    chunk_overlap: int = 150
    embedding_batch_size: int = 32
    top_k: int = 5
    version_retention: int = 5
    # Questions one visitor, or one API key, may ask per minute.
    visitor_rate_limit: int = 20
    web_rate_limit: int = 20
    worker_concurrency: int = 8
    chat_concurrency: int = 16
    # Phone calls have their own slots, so a busy line cannot block web chat. One channel uses at most half of them.
    voice_concurrency: int = 16
    # How many days visitor questions and answers are kept, for a new organization.
    history_retention_days: int = 90
    frontend_dir: Path = Path(__file__).resolve().parents[3] / "frontend" / "dist"
    data_dir: Path = Path(__file__).resolve().parents[3] / "data"
    public_url: str = ""
    # Days a browser stays signed in.
    session_days: int = 14
    # Sign-in attempts per address, and per email, in 15 minutes.
    login_rate_limit: int = 10
    # Days the sign-in audit trail is kept.
    sign_in_audit_days: int = 90
    # Ask GitHub once a day for a newer release. Off unless the environment is read, so tests never call out.
    update_check: bool = False
    # Langfuse servers the operator approved. They may use HTTP, a custom port or a private address.
    langfuse_origins: frozenset[str] = frozenset()

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(Path(__file__).resolve().parents[3] / ".env")

        def positive_int(name: str, default: int) -> int:
            value = os.getenv(name)
            if not value:
                return default
            if not value.isascii() or not value.isdigit() or int(value) < 1:
                raise ValueError(f"{name} must be a positive integer.")
            return int(value)

        update_check = (os.getenv("ASKBASE_UPDATE_CHECK") or "on").strip().lower()
        if update_check not in ("on", "off"):
            raise ValueError("ASKBASE_UPDATE_CHECK must be on or off.")

        try:
            langfuse_origins = frozenset(
                exact_origin(item) for item in os.getenv("ASKBASE_LANGFUSE_ORIGINS", "").split(",") if item.strip())
        except ValueError:
            raise ValueError("ASKBASE_LANGFUSE_ORIGINS must list origins such as http://langfuse:3000, separated by commas.") from None

        database_url = os.getenv("DATABASE_URL")
        if not database_url:
            password = os.getenv("ASKBASE_DB_PASSWORD")
            if not password:
                raise ValueError("Configure DATABASE_URL or run setup.sh or run.sh to initialize PostgreSQL.")
            database_url = URL.create(
                "postgresql", username="askbase", password=password, host="127.0.0.1",
                port=positive_int("ASKBASE_POSTGRES_PORT", 5433), database="askbase",
            ).render_as_string(hide_password=False)

        return cls(
            database_url=database_url,
            qdrant_url=os.getenv("QDRANT_URL") or cls.qdrant_url,
            redis_url=os.getenv("REDIS_URL") or cls.redis_url,
            version_retention=positive_int("VERSION_RETENTION", cls.version_retention),
            web_rate_limit=positive_int("WEB_RATE_LIMIT", cls.web_rate_limit),
            worker_concurrency=positive_int("WORKER_CONCURRENCY", cls.worker_concurrency),
            chat_concurrency=positive_int("CHAT_CONCURRENCY", cls.chat_concurrency),
            voice_concurrency=positive_int("VOICE_CONCURRENCY", cls.voice_concurrency),
            visitor_rate_limit=positive_int("VISITOR_RATE_LIMIT", cls.visitor_rate_limit),
            history_retention_days=positive_int("HISTORY_RETENTION_DAYS", cls.history_retention_days),
            session_days=positive_int("SESSION_DAYS", cls.session_days),
            login_rate_limit=positive_int("LOGIN_RATE_LIMIT", cls.login_rate_limit),
            sign_in_audit_days=positive_int("SIGN_IN_AUDIT_DAYS", cls.sign_in_audit_days),
            update_check=update_check == "on",
            langfuse_origins=langfuse_origins,
            data_dir=Path(os.getenv("DATA_DIR") or cls.data_dir).resolve(),
            public_url=os.getenv("ASKBASE_PUBLIC_URL", "").strip().rstrip("/"),
        )
