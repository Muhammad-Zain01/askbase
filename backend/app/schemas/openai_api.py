"""The supported OpenAI text subset. Conversation context always comes from AskBase."""
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
Previous = Annotated[str, Field(pattern=r"^(resp_|chatcmpl-)[a-f0-9]{32}$")]


class StrictInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ChatText(StrictInput):
    type: Literal["text"]
    text: Text


class InputText(StrictInput):
    type: Literal["input_text"]
    text: Text


class ChatMessage(StrictInput):
    role: Literal["user"]
    content: Text | Annotated[list[ChatText], Field(min_length=1, max_length=1)]


class InputMessage(StrictInput):
    type: Literal["message"] = "message"
    role: Literal["user"]
    content: Text | Annotated[list[InputText], Field(min_length=1, max_length=1)]


class StreamOptions(StrictInput):
    include_usage: bool = False


class ChatMetadata(StrictInput):
    previous_response_id: Previous | None = None


class InferenceRequest(StrictInput):
    model: str = Field(min_length=1, max_length=32)
    stream: bool = False


class ChatCompletionRequest(InferenceRequest):
    messages: list[ChatMessage] = Field(min_length=1, max_length=1)
    stream_options: StreamOptions | None = None
    metadata: ChatMetadata | None = None

    @model_validator(mode="after")
    def validate_stream(self) -> Self:
        if self.stream_options is not None and not self.stream:
            raise ValueError("Stream options require streaming.")
        return self

    @property
    def previous_response_id(self) -> str | None:
        return self.metadata.previous_response_id if self.metadata else None

    @property
    def question(self) -> str:
        content = self.messages[0].content
        return content if isinstance(content, str) else content[0].text


class ResponseRequest(InferenceRequest):
    input: Text | Annotated[list[InputMessage], Field(min_length=1, max_length=1)]

    previous_response_id: Previous | None = None

    @property
    def question(self) -> str:
        if isinstance(self.input, str):
            return self.input
        content = self.input[0].content
        return content if isinstance(content, str) else content[0].text
