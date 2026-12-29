"""The only code that asks a model for evaluation work. Callers own the usage scope and decide what a failure means."""
import json
from collections.abc import Sequence
from typing import TypeVar

from openai import OpenAI
from pydantic import ValidationError

from app.core.errors import ServiceError
from app.repositories.provider_repository import ProviderRepository
from app.schemas.evaluation import AskedQuestion, TestedAnswer
from app.schemas.model_roles import ChatModel
from app.schemas.rag import StoredPassage
from app.schemas.usage import Operation
from app.services.evaluation_prompts import (
    DRAFT_ANSWER,
    JUDGE,
    READ_PASSAGES,
    WRITE_QUESTIONS,
    DraftedAnswer,
    Judgement,
    PassageReading,
    Reply,
    WrittenQuestion,
    WrittenQuestions,
)
from app.services.model_usage import ModelCall, ModelClient
from app.services.usage_service import current_scope

ReplyType = TypeVar("ReplyType", bound=Reply)

TIMEOUT_SECONDS = 60
# Passages to look through for a good answer. More than chat reads, so a search problem does not look like missing knowledge.
WIDE_SEARCH = 20
# Sends the SDK repeats by itself after a rate limit or a dropped connection.
SDK_RETRIES = 2
# How often one question is asked when the reply cannot be used.
ATTEMPTS = 2
# Room for a reasoning model to think. A reply that is cut off is invalid, never a verdict.
MAX_OUTPUT_TOKENS = 8192

INVALID_REPLY = "The evaluation model returned an invalid reply. Try again, or choose another model."
ASK_AGAIN = "That reply did not follow the schema. Reply again with the JSON object only."


def numbered(passages: Sequence[StoredPassage]) -> list[dict]:
    return [{"number": number, "source": passage.title, "text": passage.text}
            for number, passage in enumerate(passages, 1)]


class EvaluationModel:
    def __init__(self, providers: ProviderRepository):
        self.providers = providers

    def require_key(self, org_id: str, model: ChatModel) -> None:
        self.providers.require(org_id, model.provider)

    def write_questions(self, org_id: str, model: ChatModel, passages: Sequence[StoredPassage], count: int,
                        already_asked: Sequence[str]) -> list[WrittenQuestion]:
        data = {"count": count, "already_asked": already_asked, "passages": numbered(passages)}
        return self._ask(org_id, model, "generate", WRITE_QUESTIONS, data, WrittenQuestions).questions

    def draft_answer(self, org_id: str, model: ChatModel, question: str,
                     passages: Sequence[StoredPassage]) -> DraftedAnswer:
        data = {"question": question, "passages": numbered(passages)}
        return self._ask(org_id, model, "generate", DRAFT_ANSWER, data, DraftedAnswer)

    def judge(self, org_id: str, model: ChatModel, asked: AskedQuestion, tested: TestedAnswer) -> Judgement:
        """Compares the model's own words, with everything it could have them from. The tool check is not its work."""
        data = {**asked.model_dump(include={"question", "expects", "good_answer", "bad_answer"}, exclude_none=True),
                "new_answer": tested.original or tested.answer,
                "documents": [passage.text for passage in tested.passages],
                "tools": [{"tool": call.label, "sent": call.sent, "worked": call.ok, "returned": call.returned}
                          for call in tested.tools if call.key != "knowledge"]}
        return self._ask(org_id, model, "judge", JUDGE, data, Judgement)

    def read_passages(self, org_id: str, model: ChatModel, asked: AskedQuestion,
                      passages: Sequence[StoredPassage]) -> PassageReading:
        data = {"question": asked.question, "good_answer": asked.good_answer, "passages": numbered(passages)}
        reading = self._ask(org_id, model, "judge", READ_PASSAGES, data, PassageReading)
        known = set(range(1, len(passages) + 1))
        return PassageReading(states=reading.states & known, differs=reading.differs & known)

    def _ask(self, org_id: str, model: ChatModel, operation: Operation, instructions: str, data: dict,
             reply_type: type[ReplyType]) -> ReplyType:
        schema = json.dumps(reply_type.model_json_schema())
        messages = [
            {"role": "system", "content": f"{instructions}\n\nReply with one JSON object that follows this schema:\n{schema}"},
            {"role": "user", "content": json.dumps(data, ensure_ascii=False)},
        ]
        call = ModelCall(current_scope(org_id), model.provider, operation, model.model)
        options = self.providers.options(org_id, model.provider, timeout=TIMEOUT_SECONDS, max_retries=SDK_RETRIES)
        with OpenAI(**options, http_client=ModelClient(call)) as client:
            for _ in range(ATTEMPTS):
                completion = client.chat.completions.create(
                    model=model.transport_id, messages=messages, max_completion_tokens=MAX_OUTPUT_TOKENS,
                    response_format={"type": "json_object"})
                text = (completion.choices[0].message.content if completion.choices else None) or ""
                try:
                    return reply_type.model_validate_json(text)
                except ValidationError:
                    messages += [{"role": "assistant", "content": text}, {"role": "user", "content": ASK_AGAIN}]
        # Raised here and not inside the handler: a validation error repeats the model's text.
        raise ServiceError(502, INVALID_REPLY)
