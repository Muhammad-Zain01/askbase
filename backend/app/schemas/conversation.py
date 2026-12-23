from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.rag import Citation, RetrievalTrace
from typing import Literal


class SessionCreate(BaseModel):
    title: str = Field(default="New conversation", min_length=1, max_length=200)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Enter a session title.")
        return value.strip()


class SessionUpdate(SessionCreate):
    title: str = Field(min_length=1, max_length=200)


class SessionResponse(SessionCreate):
    id: str
    created_at: str
    updated_at: str


class ConfirmationAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["delete", "cancel"]


class MessageResponse(BaseModel):
    id: str
    session_id: str
    position: int
    role: Literal["user", "assistant"]
    content: str
    citations: list[Citation]
    retrieval: RetrievalTrace | None = None
    created_at: str
