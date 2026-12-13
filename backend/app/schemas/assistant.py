from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.rag import ChatMessage, Citation
from app.schemas.settings import provider_model

MAX_ORIGINS = 20
MAX_RETENTION_DAYS = 3650


def normalize_origin(value: str) -> str:
    """`https://example.com` or `http://localhost:3000`: a scheme, a host and an optional port, nothing else."""
    parts = urlsplit(value.strip())
    try:
        port = parts.port
    except ValueError:
        port = -1
    if (parts.scheme not in ("http", "https") or not parts.hostname or port == -1
            or parts.path not in ("", "/") or parts.query or parts.fragment or parts.username or parts.password):
        raise ValueError(f"{value.strip()!r} is not a website origin. Use a form such as https://example.com.")
    return f"{parts.scheme}://{parts.netloc.lower()}"


class AssistantUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    instructions: str | None = Field(default=None, max_length=2000)
    chat_model: str | None = Field(default=None, max_length=200)
    top_k: int | None = Field(default=None, ge=1, le=20, strict=True)
    published: bool | None = None
    show_sources: bool | None = None
    allowed_origins: list[str] | None = Field(default=None, max_length=MAX_ORIGINS)
    history_retention_days: int | None = Field(default=None, ge=1, le=MAX_RETENTION_DAYS, strict=True)

    @field_validator("instructions")
    @classmethod
    def clean_instructions(cls, value: str | None) -> str | None:
        return None if value is None else value.strip()

    @field_validator("chat_model")
    @classmethod
    def clean_model(cls, value: str | None) -> str | None:
        value = value.strip() if value else None
        return provider_model(value) if value else None

    @field_validator("top_k", "published", "show_sources", "allowed_origins", "instructions", "history_retention_days")
    @classmethod
    def not_null(cls, value):
        if value is None:
            raise ValueError("This setting cannot be null.")
        return value

    @field_validator("allowed_origins")
    @classmethod
    def clean_origins(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(normalize_origin(origin) for origin in value))


class AssistantResponse(BaseModel):
    instructions: str
    chat_model: str | None
    # What the assistant answers with on the draft: its own model, else the organization's.
    effective_chat_model: str
    top_k: int
    published: bool
    show_sources: bool
    allowed_origins: list[str]
    history_retention_days: int
    # The release visitors are answered from, or None while nothing has been published.
    live_release: int | None
    updated_at: str


class ApiKeyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a name for the key.")
        return value


class ApiKeyResponse(BaseModel):
    id: str
    name: str
    prefix: str
    created_at: str


class ApiKeyCreated(ApiKeyResponse):
    # The only time the key is ever shown.
    key: str


class PublicAssistant(BaseModel):
    name: str
    show_sources: bool


class VisitorQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=1000)
    history: list[ChatMessage] = Field(default_factory=list, max_length=8)
    previous_exchange_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")

    @field_validator("question")
    @classmethod
    def require_question(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a question.")
        return value


class VisitorPresenceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    opened: bool = Field(strict=True)
    revision: int = Field(ge=1, le=9_007_199_254_740_991, strict=True)


class VisitorAnswer(BaseModel):
    activity: list[dict] = Field(default_factory=list)
    # Names this answer, so the visitor can rate it.
    id: str
    answer: str
    # answered: grounded in the documents; conversation: a greeting or thanks; no_answer: the documents do not say.
    status: Literal["answered", "conversation", "no_answer"]
    citations: list[Citation]
    # The release the answer came from.
    release: int
