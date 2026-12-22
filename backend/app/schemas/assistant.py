from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.channels import ChatAppearance, WidgetAppearance
from app.schemas.rag import Citation, FormField
from app.core.providers import provider_model

MAX_RETENTION_DAYS = 3650


class AssistantUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    instructions: str | None = Field(default=None, max_length=2000)
    chat_model: str | None = Field(default=None, max_length=200)
    top_k: int | None = Field(default=None, ge=1, le=20, strict=True)
    show_sources: bool | None = None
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

    @field_validator("top_k", "show_sources", "instructions", "history_retention_days")
    @classmethod
    def not_null(cls, value):
        if value is None:
            raise ValueError("This setting cannot be null.")
        return value


class AssistantResponse(BaseModel):
    instructions: str
    chat_model: str | None
    # What the assistant answers with on the draft: its own model, else the organization's.
    effective_chat_model: str
    top_k: int
    show_sources: bool
    history_retention_days: int
    updated_at: str


class PublicAssistant(BaseModel):
    appearance: WidgetAppearance | ChatAppearance | None = None
    welcome: str | None = None
    autofocus: bool | None = None
    name: str
    show_sources: bool


# The longest question any channel accepts.
MAX_QUESTION = 1000


class VisitorQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=MAX_QUESTION)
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
    # answered: cites its sources; conversation: small talk or about the assistant; no_answer: the sources do not say.
    status: Literal["answered", "conversation", "no_answer"]
    citations: list[Citation]
    # The version the answer came from.
    version: int
    # The values the reply asks for, on Web chat and Widget only. Submitting them sends an ordinary question.
    form: list[FormField] | None = None
