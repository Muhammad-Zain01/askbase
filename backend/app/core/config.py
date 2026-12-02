import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv


@dataclass(frozen=True)
class Settings:
    api_key: str = field(default="", repr=False)
    chat_model: str = "openai/gpt-6-luna"
    qdrant_url: str = "http://127.0.0.1:6333"
    redis_url: str = field(default="redis://127.0.0.1:6380/0", repr=False)
    provider_url: str = "https://openrouter.ai/api/v1"
    embedding_model: str = "openai/text-embedding-3-small"
    vector_size: int = 1536
    collection: str = "rag_text_embedding_3_small_v1"
    max_file_size: int = 2 * 1024 * 1024
    max_chunks: int = 256
    chunk_size: int = 1000
    chunk_overlap: int = 150
    embedding_batch_size: int = 32
    top_k: int = 5
    data_dir: Path = Path(__file__).resolve().parents[3] / "data"

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(Path(__file__).resolve().parents[3] / ".env")
        return cls(
            api_key=os.getenv("OPENROUTER_API_KEY", "").strip(),
            chat_model=(os.getenv("OPENROUTER_CHAT_MODEL") or "").strip() or cls.chat_model,
            qdrant_url=os.getenv("QDRANT_URL") or cls.qdrant_url,
            redis_url=os.getenv("REDIS_URL") or cls.redis_url,
            data_dir=Path(os.getenv("DATA_DIR") or cls.data_dir).resolve(),
        )
