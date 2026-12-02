from pydantic import BaseModel, ConfigDict, Field, field_validator


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    chat_model: str | None = Field(default=None, max_length=200)
    chunk_size: int | None = Field(default=None, ge=200, le=8000, strict=True)
    chunk_overlap: int | None = Field(default=None, ge=0, le=7999, strict=True)

    @field_validator("chat_model")
    @classmethod
    def clean_model(cls, value: str | None) -> str | None:
        value = value.strip() if value else None
        if value and ("/" not in value or any(c.isspace() for c in value)):
            raise ValueError("Use a provider/model identifier, for example openai/gpt-6-luna.")
        return value or None

    @field_validator("chunk_size", "chunk_overlap")
    @classmethod
    def non_null_chunks(cls, value: int | None) -> int:
        if value is None:
            raise ValueError("Chunk settings cannot be null.")
        return value


class SettingsResponse(BaseModel):
    chat_model: str | None
    effective_chat_model: str
    default_chat_model: str
    chunk_size: int
    chunk_overlap: int
    updated_at: str
