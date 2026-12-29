"""Writes questions and good answers from the Draft. Nothing is kept that a passage does not say word for word."""
from collections.abc import Sequence
from math import ceil

from app.core.errors import ServiceError
from app.core.target import Target
from app.schemas.evaluation import DraftedGoodAnswer, QuestionInput, Source
from app.schemas.model_roles import ChatModel
from app.schemas.rag import StoredPassage
from app.services.evaluation_model import WIDE_SEARCH, EvaluationModel
from app.services.evaluation_prompts import Quote
from app.services.retrieval_service import RetrievalService

PASSAGES_PER_CALL = 10
QUESTIONS_PER_CALL = 5

UNSUPPORTED = "The drafted answer was not supported by your documents. Try again, or write it yourself."


def share(count: int, parts: int) -> list[int]:
    """Splits a number into even parts. When there are fewer than one for each, they are spread over the whole list."""
    return [count * (part + 1) // parts - count * part // parts for part in range(parts)]


def sample(passages: Sequence, size: int) -> list:
    """At most `size` passages, evenly spaced, so questions reach the whole document."""
    if len(passages) <= size:
        return list(passages)
    return [passages[len(passages) * index // size] for index in range(size)]


def sections(passages: Sequence[StoredPassage], count: int) -> list[tuple[list[StoredPassage], int]]:
    """The passages of each writing call, with the number of questions to ask for."""
    calls = min(ceil(count / QUESTIONS_PER_CALL), len(passages))
    return [(sample(passages[len(passages) * call // calls:len(passages) * (call + 1) // calls], PASSAGES_PER_CALL), questions)
            for call, questions in enumerate(share(count, calls))]


def words(text: str) -> str:
    """Text without its line breaks and repeated spaces, which a model does not copy."""
    return " ".join(text.split())


def find_source(quote: Quote, passages: Sequence[StoredPassage]) -> Source | None:
    """Where a quote comes from. None when it is not word for word in the passage it names."""
    if quote.passage > len(passages):
        return None
    passage = passages[quote.passage - 1]
    if words(quote.quote) not in words(passage.text):
        return None
    return Source(filename=passage.title, page=passage.page, quote=quote.quote)


class EvaluationWriter:
    def __init__(self, model: EvaluationModel, retrieval: RetrievalService):
        self.model = model
        self.retrieval = retrieval

    def write_questions(self, org_id: str, model: ChatModel, document_id: str, count: int,
                        already_asked: Sequence[str]) -> list[QuestionInput]:
        """Up to `count` questions about one document. Each good answer is backed by exact quotes."""
        written: list[QuestionInput] = []
        for passages, wanted in sections(self.retrieval.document_passages(org_id, document_id), count):
            asked = [*already_asked, *(item.question for item in written)]
            for reply in self.model.write_questions(org_id, model, passages, wanted, asked)[:wanted]:
                sources = [find_source(quote, passages) for quote in reply.quotes]
                if None not in sources:
                    written.append(QuestionInput(question=reply.question, good_answer=reply.good_answer, sources=sources))
        return written

    def draft_answer(self, org_id: str, model: ChatModel, question: str) -> DraftedGoodAnswer:
        """A good answer for a person to check, or none when the Draft does not cover the question."""
        draft = Target.draft()
        pipeline = self.retrieval.versions.pipeline(org_id, draft)
        passages = self.retrieval.search(org_id, draft, pipeline, question, WIDE_SEARCH)
        reply = self.model.draft_answer(org_id, model, question, passages) if passages else None
        if reply is None or not reply.covered:
            return DraftedGoodAnswer(good_answer=None, sources=[])
        sources = [source for quote in reply.quotes if (source := find_source(quote, passages))]
        if not sources:
            raise ServiceError(502, UNSUPPORTED)
        return DraftedGoodAnswer(good_answer=reply.good_answer, sources=sources)
