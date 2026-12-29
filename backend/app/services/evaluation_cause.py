"""Why an answer probably failed: one model call reads the passages, and code decides from what it read."""
from collections.abc import Set

from app.core.target import Target
from app.schemas.evaluation import AskedQuestion, Cause, CausePassage, LikelyCause, RunConfig, TestedAnswer
from app.schemas.rag import Citation
from app.services.evaluation_model import WIDE_SEARCH, EvaluationModel
from app.services.retrieval_service import RetrievalService


def likely_cause(*, searched: bool, given: Set[int], states: Set[int], differs: Set[int]) -> Cause:
    """All sets hold passage numbers. `given` are the passages the assistant read, `states` those that state the good
    answer and `differs` those that say something else about it. The first rule that matches decides."""
    if not searched:
        return "answer"
    if states and differs - states:
        return "conflict"
    if states & given:
        return "answer"
    if states:
        return "search"
    if differs:
        return "wrong"
    return "missing"


def key_of(passage: Citation) -> str:
    return passage.point_id or f"{passage.document_id}:{passage.chunk}"


class CauseFinder:
    def __init__(self, model: EvaluationModel, retrieval: RetrievalService):
        self.model = model
        self.retrieval = retrieval

    def find(self, org_id: str, target: Target, config: RunConfig, asked: AskedQuestion, tested: TestedAnswer) -> LikelyCause:
        """Looks for the good answer itself in the tested knowledge, beside what the assistant had read."""
        if not tested.searched:
            return LikelyCause(cause="answer", passages=[])
        # Of a cut passage the assistant read only a part, so the whole one counts as new.
        read = {key_of(passage) for passage in tested.passages if not passage.truncated}
        found = self.retrieval.search(org_id, target, config.settings, asked.good_answer, WIDE_SEARCH)
        # The passages it read keep the numbers its answer cites. The others follow.
        last = max((passage.id for passage in tested.passages), default=0)
        missed = [passage for passage in found if key_of(passage) not in read]
        passages = [*tested.passages,
                    *(passage.model_copy(update={"id": last + number}) for number, passage in enumerate(missed, 1))]
        if not passages:
            return LikelyCause(cause="missing", passages=[])
        reading = self.model.read_passages(org_id, config.judge, asked, passages)
        cause = likely_cause(searched=True, given=set(range(1, len(tested.passages) + 1)),
                             states=reading.states, differs=reading.differs)
        return LikelyCause(cause=cause, passages=[
            CausePassage(**passage.model_dump(), agrees=number in reading.states)
            for number, passage in enumerate(passages, 1) if number in reading.states | reading.differs])
