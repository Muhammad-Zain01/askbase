import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv


# The embedding models an organization can choose, with the length of the vectors each one returns. The draft
# collection is created with that length, so a model can only be used with the dimension listed here.
EMBEDDING_MODELS = {
    "openai/text-embedding-3-small": 1536,
    "openai/text-embedding-3-large": 3072,
}


@dataclass(frozen=True)
class Settings:
    qdrant_url: str = "http://127.0.0.1:6333"
    redis_url: str = field(default="redis://127.0.0.1:6380/0", repr=False)
    embedding_model: str = "openai/text-embedding-3-small"
    max_file_size: int = 2 * 1024 * 1024
    max_chunks: int = 256
    chunk_size: int = 1000
    chunk_overlap: int = 150
    embedding_batch_size: int = 32
    top_k: int = 5
    release_retention: int = 5
    # Questions one visitor, or one API key, may ask per minute.
    visitor_rate_limit: int = 20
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

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(Path(__file__).resolve().parents[3] / ".env")
        return cls(
            qdrant_url=os.getenv("QDRANT_URL") or cls.qdrant_url,
            redis_url=os.getenv("REDIS_URL") or cls.redis_url,
            release_retention=int(os.getenv("RELEASE_RETENTION") or cls.release_retention),
            visitor_rate_limit=int(os.getenv("VISITOR_RATE_LIMIT") or cls.visitor_rate_limit),
            history_retention_days=int(os.getenv("HISTORY_RETENTION_DAYS") or cls.history_retention_days),
            data_dir=Path(os.getenv("DATA_DIR") or cls.data_dir).resolve(),
            public_url=os.getenv("ASKBASE_PUBLIC_URL", "").strip().rstrip("/"),
        )
