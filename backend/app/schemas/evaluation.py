from typing import Literal

from app.core.providers import PROVIDERS, ProviderId, provider_model
from app.schemas.model_roles import ChatModel
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Metric = Literal["context_precision", "context_recall", "faithfulness", "factual_correctness"]


class EvaluationDefaults(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    generator_provider: ProviderId
    judge_provider: ProviderId
    generator_model: str = Field(min_length=3, max_length=200)
    judge_model: str = Field(min_length=3, max_length=200)
    question_count: int = Field(default=25, ge=1, le=50, strict=True)
    metrics: list[Metric] = Field(default_factory=lambda: ["context_precision", "context_recall", "faithfulness", "factual_correctness"], min_length=1, max_length=4)
    timeout: int = Field(default=60, ge=10, le=180, strict=True)
    retries: int = Field(default=2, ge=0, le=3, strict=True)
    concurrency: int = Field(default=2, ge=1, le=4, strict=True)

    @classmethod
    def initial(cls, provider: ProviderId):
        model = ChatModel.resolve(provider, None).model
        return cls(generator_provider=provider, judge_provider=provider, generator_model=model, judge_model=model)

    @model_validator(mode="after")
    def supported_models(self):
        if ("generator" not in PROVIDERS[self.generator_provider].roles
                or "judge" not in PROVIDERS[self.judge_provider].roles):
            raise ValueError("Choose providers that support evaluations.")
        ChatModel.resolve(self.generator_provider, self.generator_model)
        ChatModel.resolve(self.judge_provider, self.judge_model)
        return self

    @field_validator("generator_model", "judge_model")
    @classmethod
    def model_name(cls, value):
        return provider_model(value)

    @field_validator("metrics")
    @classmethod
    def unique_metrics(cls, value):
        return list(dict.fromkeys(value))


class DatasetCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    document_id: str = Field(min_length=1)
    name: str = Field(default="Evaluation dataset", min_length=1, max_length=200)
    question_count: int | None = Field(default=None, ge=1, le=50, strict=True)
    generator_provider: ProviderId | None = None
    generator_model: str | None = Field(default=None, min_length=3, max_length=200)

    @field_validator("generator_model")
    @classmethod
    def model_name(cls, value):
        return value if value is None else provider_model(value)


class Evidence(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=16000)
    page: int | None = None
    chunk: int | None = None
    relevance: Literal[1, 2] | None = None


class CaseInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    question: str = Field(min_length=1, max_length=1000)
    reference_answer: str = Field(min_length=1, max_length=8000)
    evidence: list[Evidence] = Field(default_factory=list, max_length=30)
    kind: Literal["answer", "greeting", "unanswerable"] = "answer"
    review_status: Literal["pending", "approved", "rejected"] = "pending"


class ManualCaseCreate(CaseInput):
    """A question written by hand. It joins its document's newest question set, or starts one."""
    document_id: str = Field(min_length=1)


class RunCreate(BaseModel):
    """Run one question set, or every approved question of a document (the Questions page runs by document)."""
    model_config = ConfigDict(extra="forbid")
    dataset_id: str | None = None
    document_id: str | None = None
    scope: Literal["library", "document"] = "library"
    # The knowledge to test: the draft, the latest release, or one release such as r2.
    target: str = "draft"

    @model_validator(mode="after")
    def exactly_one_target(self):
        if (self.dataset_id is None) == (self.document_id is None):
            raise ValueError("Give either dataset_id or document_id.")
        return self
