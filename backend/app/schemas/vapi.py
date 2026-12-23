"""What AskBase reads of a Vapi Custom LLM request. No other module knows Vapi's field names."""
import re
from collections.abc import Sequence
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.assistant import MAX_QUESTION

THREAD = re.compile(r"[\x21-\x7e]{1,128}")


def text_of(content: Any) -> str:
    """A message's text, whether it is a string or a list of parts."""
    if isinstance(content, list):
        content = " ".join(part["text"] for part in content if isinstance(part, dict) and isinstance(part.get("text"), str))
    return " ".join(content.split()) if isinstance(content, str) else ""


def heard(text: str) -> str:
    """The words alone, so punctuation and markup that a voice does not say cannot hide a match."""
    return " ".join(re.findall(r"\w+", re.sub(r"<[^<>]*>", " ", text).casefold()))


class VapiRequest(BaseModel):
    """Everything else Vapi sends (phone numbers, live call addresses, its own prompt and tools) is dropped here."""

    model_config = ConfigDict(extra="ignore")
    messages: list[Any] = Field(default_factory=list)
    model: Any = None
    stream: Any = None
    call: Any = Field(default=None, repr=False)

    @property
    def thread(self) -> str | None:
        """The call this belongs to. It is a label and grants nothing."""
        identifier = self.call.get("id") if isinstance(self.call, dict) else None
        return identifier if isinstance(identifier, str) and THREAD.fullmatch(identifier) else None

    @property
    def model_name(self) -> str:
        return self.model if isinstance(self.model, str) and 0 < len(self.model) <= 200 else "askbase"

    def words(self, notices: Sequence[str]) -> str:
        """What the caller said since the last real answer. Vapi sends a caller who pauses in several pieces. Our own
        notices, or as much of one as was heard, are not answers: without skipping them a caller who talks over the
        waiting message would lose the first half of the question."""
        fixed = [heard(notice) for notice in notices if notice]
        pieces: list[str] = []
        for message in reversed(self.messages):
            if not isinstance(message, dict):
                continue
            text = text_of(message.get("content"))
            if message.get("role") == "user" and text:
                pieces.insert(0, text)
            elif message.get("role") == "assistant" and (said := heard(text)):
                if not any(notice.startswith(said) for notice in fixed):
                    break
        question = " ".join(pieces)
        if len(question) > MAX_QUESTION:
            # The question usually comes last.
            question = question[-MAX_QUESTION:].partition(" ")[2] or question[-MAX_QUESTION:]
        return question
