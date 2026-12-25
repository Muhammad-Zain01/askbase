"""Content-free units. One attempted dispatch is one observation, regardless of callback count."""

from decimal import Decimal
from hashlib import sha256
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.config import EMBEDDING_MODELS
from app.core.providers import PROVIDERS

Channel = Literal[
    "draft", "version", "hosted", "widget", "response_api", "evaluation", "generation", "ingestion",
    "reindex", "import", "probe", "publication", "slack", "gmail", "telegram", "vapi", "whatsapp",
]
Operation = Literal[
    "answer", "embed_query", "embed_document", "embed_generation", "generate", "review", "judge",
    "scraper", "search_web", "search_news", "map_site", "crawl_site", "research_web", "lookup_company", "poll", "cancel",

    "discover", "inspect", "run",
    "api_get", "api_write", "fetch", "python", "extract", "vector_search", "vector_write",
]
MAX_COUNT = 2**63 - 1
Count = Annotated[int, Field(strict=True, ge=0, le=MAX_COUNT)]


class Quantities(BaseModel):
    """Only observed integer measures. Missing counters never imply zero cost."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    input_tokens: Count | None = None
    output_tokens: Count | None = None
    cached_tokens: Count | None = None
    cache_write_tokens: Count | None = None
    reasoning_tokens: Count | None = None
    texts: Count | None = None
    pages: Count | None = None
    credits: Count | None = None
    elapsed_ms: Count | None = None


def _count(data: object, name: str) -> int | None:
    value = data.get(name) if isinstance(data, dict) else None
    if type(value) is int and 0 <= value <= MAX_COUNT:
        return value
    return None


def model_usage(usage: object, *, texts: int | None = None) -> Quantities:
    """OpenAI-compatible JSON usage at the HTTP boundary, independent of LangChain totals."""
    row = usage if isinstance(usage, dict) else {}
    inputs = _count(row, "prompt_tokens")
    outputs = _count(row, "completion_tokens")

    def subset(group: str, name: str, total: int | None) -> int | None:
        value = _count(row.get(group), name)
        return value if value is not None and total is not None and value <= total else None

    return Quantities(
        texts=texts,
        input_tokens=inputs,
        output_tokens=outputs,
        cached_tokens=subset("prompt_tokens_details", "cached_tokens", inputs),
        cache_write_tokens=subset("prompt_tokens_details", "cache_write_tokens", inputs),
        reasoning_tokens=subset("completion_tokens_details", "reasoning_tokens", outputs),
    )


Provider = Literal["openrouter", "openai", "anthropic", "gemini", "contextdev", "firecrawl", "monid", "api", "website", "local", "qdrant"]
Outcome = Literal["completed", "failed", "rejected", "uncertain", "cancelled"]
PUBLIC_MODELS = frozenset(EMBEDDING_MODELS).union(*(provider.chat_models for provider in PROVIDERS.values()))


class Attempt(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID = Field(default_factory=uuid4)
    parent_id: UUID
    channel: Channel
    operation: Operation
    provider: Provider
    started_at: AwareDatetime
    model: str | None = None
    job_id: UUID | None = None
    run_id: UUID | None = None
    version: int | None = Field(default=None, gt=0, strict=True)

    @field_validator("model")
    @classmethod
    def model_label(cls, value: str | None) -> str | None:
        # Routed model identifiers can be arbitrary strings, including private account names.
        if value is None or value in PUBLIC_MODELS:
            return value
        return "custom-" + sha256(value.encode()).hexdigest()[:16]


PriceUnit = Literal["million_tokens", "request", "texts", "pages", "credits"]


class Charge(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    basis: Literal["incomplete", "unpriced", "free", "estimated", "reported"] = "incomplete"
    amount: Decimal | None = Field(default=None, ge=0, max_digits=38, decimal_places=18, strict=True)
    currency: str | None = Field(default=None, pattern=r"^(?:[A-Z]{3}|credits)$")
    source: Literal["provider", "operator"] | None = None
    unit: PriceUnit | None = None
    effective_from: AwareDatetime | None = None
    effective_to: AwareDatetime | None = None
    revision: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9._-]{1,64}$")

    @model_validator(mode="after")
    def consistent(self):
        if self.source == "operator":
            if self.unit is None or self.effective_from is None:
                raise ValueError("Missing rate metadata.")
        elif any(value is not None for value in (self.unit, self.effective_from, self.effective_to)):
            raise ValueError("Unexpected rate metadata.")
        fields = (self.amount, self.currency, self.source, self.revision)
        if self.basis in ("unpriced", "incomplete"):
            if any(value is not None for value in fields):
                raise ValueError("Unknown prices cannot carry amounts.")
        elif any(value is None for value in fields):
            raise ValueError("A price must include a currency and provenance.")
        elif self.basis == "free" and self.amount != 0:
            raise ValueError("A free rate must be zero.")
        elif (self.basis == "reported") != (self.source == "provider"):
            raise ValueError("Only the provider can report a charge.")
        return self


def web_usage(operation: Operation, payload: object) -> Quantities:
    if not isinstance(payload, dict):
        return Quantities()
    # Poll snapshots may repeat cumulative job totals. Never add them to a submission.
    if operation in ("poll", "cancel"):
        return Quantities()
    rows = payload.get("results", payload.get("data"))
    if isinstance(rows, dict):
        rows = rows.get("news" if operation == "search_news" else "web")
    pages = len(rows) if isinstance(rows, list) else None
    if operation == "scraper":
        markdown = payload.get("markdown")
        success = markdown.get("success") if isinstance(markdown, dict) else payload.get("success")
        pages = 1 if success is True else None
    if operation == "lookup_company":
        return Quantities(credits=_count(payload.get("key_metadata"), "credits_consumed"))
    return Quantities(pages=pages, credits=_count(payload, "creditsUsed"))
