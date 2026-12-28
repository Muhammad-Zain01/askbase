from typing import Literal

from pydantic import BaseModel, Field, field_validator


class StoredPassage(BaseModel):
    document_id: str | None = None
    source_id: str | None = None
    source_url: str | None = None
    source_title: str | None = None
    index_version: str | None = None
    chunk_size: int
    chunk_overlap: int
    filename: str
    page: int | None
    chunk: int
    text: str

    @property
    def title(self) -> str:
        """What a person calls the document: a page's title or address, or a file's name."""
        return self.source_title or self.source_url or self.filename


EvidenceKind = Literal["indexed", "web", "tool"]


class Citation(StoredPassage):
    id: int
    score: float | None
    kind: EvidenceKind = "indexed"
    fetched_at: str | None = None
    truncated: bool = False
    point_id: str | None = Field(None, exclude=True)


class RetrievedPassage(Citation):
    search: int = 1
    rank: int
    sent_to_model: bool


class Confirmation(BaseModel):
    """A delete that waits for a click in the browser."""

    # "deleting" lasts only while the request is running, or stays when the server stopped during it.
    status: Literal["waiting", "deleting", "deleted", "cancelled", "failed", "unconfirmed", "expired"] = "waiting"
    label: str
    app: str
    record: dict[str, str | int | float]
    expires_at: str


class PendingDelete(Confirmation):
    """What the server keeps beside it. None of these fields leaves the server."""

    user_id: str
    connector_id: str
    operation: str
    record_id: str
    # How the tool was approved when it was asked for, checked again at the click.
    revision: str | None
    definition: dict | None


class RetrievalTrace(BaseModel):
    latency_ms: float
    passages: list[RetrievedPassage]
    activity: list[dict] = Field(default_factory=list)
    requested_target: str | None = None
    target: str | None = None
    status: str | None = None
    # Serialized as the public fields only.
    confirmation: Confirmation | None = None


class DocumentResponse(BaseModel):
    id: str
    filename: str
    content_hash: str
    size_bytes: int
    status: Literal["pending", "processing", "ready", "failed"]
    chunk_count: int
    last_error: str | None
    created_at: str
    updated_at: str
    attempt_count: int
    source_id: str | None = None
    source_url: str | None = None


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
    # Which knowledge answers: the draft (the default), the latest version, or one version such as v2.
    target: str = "draft"
    history: list[ChatMessage] = Field(default_factory=list, max_length=8)

    @field_validator("question")
    @classmethod
    def require_question(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a question.")
        return value


class Person(BaseModel):
    """Who wrote an email: the address Gmail authenticated, and the name they send it under when there is one."""

    email: str
    name: str | None = None


class FormField(BaseModel):
    """One value a tool needs, as the visitor sees it. The label is the name the submitted message uses."""

    label: str
    type: Literal["string", "integer", "number"]
    required: bool


class ChatResponse(BaseModel):
    message_id: str | None = None
    session_id: str | None = None
    answer: str
    # answered: cites its sources; conversation: small talk or about the assistant; no_answer: the sources do not say.
    status: Literal["answered", "conversation", "no_answer"] = "answered"
    citations: list[Citation] = Field(default_factory=list)
    retrieval: RetrievalTrace | None = None
    # Only a visitor's web answer carries it on (VisitorAnswer.form).
    form: list[FormField] | None = Field(None, exclude=True)


class ModelAnswer(BaseModel):
    answer: str
    citation_ids: list[int]
    kind: Literal["answer", "conversation", "insufficient_information"] = "answer"
    # The tool whose values the reply asks for.
    form: str | None = None

    @field_validator("form", mode="before")
    @classmethod
    def optional_form(cls, value):
        """A malformed form never costs the visitor the reply."""
        return value if isinstance(value, str) else None


