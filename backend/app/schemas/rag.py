from typing import Literal

from pydantic import BaseModel, Field, field_validator


class StoredPassage(BaseModel):
    document_id: str | None = None
    source_id: str | None = None
    source_url: str | None = None
    source_title: str | None = None
    index_version: str | None = None
    chunk_size: int | None = None
    chunk_overlap: int | None = None
    filename: str
    page: int | None
    chunk: int
    text: str


class Citation(StoredPassage):
    id: int
    score: float


class RetrievedPassage(Citation):
    rank: int
    sent_to_model: bool


class RetrievalTrace(BaseModel):
    latency_ms: float
    passages: list[RetrievedPassage]


class UploadAccepted(BaseModel):
    filename: str
    document_id: str
    job_id: str


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    session_id: str | None = Field(default=None, min_length=1, max_length=100)
    question: str = Field(min_length=1, max_length=1000)
    history: list[ChatMessage] = Field(default_factory=list, max_length=8)

    @field_validator("question")
    @classmethod
    def require_question(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a question.")
        return value


class ChatResponse(BaseModel):
    session_id: str | None = None
    answer: str
    citations: list[Citation] = Field(default_factory=list)
    retrieval: RetrievalTrace | None = None


class ModelAnswer(BaseModel):
    answer: str
    citation_ids: list[int]
    kind: Literal["answer", "conversation", "insufficient_information"] = "answer"


