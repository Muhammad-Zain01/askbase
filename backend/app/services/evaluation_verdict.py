"""Whether an answer passes. The evaluation model lists what it found; code decides, so the lists and the verdict agree."""
from collections.abc import Sequence

from app.schemas.evaluation import AskedQuestion, Gap, Graded, Problem, TestedAnswer, ToolCheck
from app.services.evaluation_prompts import Judgement

REPLACED = "AskBase replaced the reply, because it named no valid source"
DOCUMENTS_DISAGREE = "Your documents disagree with the good answer."
TOOLS_DISAGREE = "A tool returned something else than the good answer."
CHANGED_DATA = "It used {label}, which changes data. The question does not expect that."


def grade(asked: AskedQuestion, tested: TestedAnswer, judgement: Judgement, check: ToolCheck, unexpected: Sequence[str]) -> Graded:
    """`check` is what was wrong with the expected tool, and `unexpected` the changing tools of a question without one."""
    answer_problems: list[Problem] = [name for name in ("missed", "wrong") if getattr(judgement, name)]
    problems: list[Problem] = answer_problems + (["tool"] if check.problems else [])
    # An honest "I don't know" is replaced too when the model labels it wrongly. A customer sees no difference.
    honest = asked.expects == "not_covered" and not answer_problems and not judgement.made_up
    if tested.original is not None and not honest:
        problems.append("replaced")

    summary = list(check.problems)
    if answer_problems or ("replaced" in problems and judgement.made_up):
        summary.append(judgement.summary)
    elif "replaced" in problems:
        summary.append(REPLACED)

    warnings = [CHANGED_DATA.format(label=label) for label in unexpected]
    if judgement.sources_disagree:
        warnings.append(DOCUMENTS_DISAGREE if tested.passages else TOOLS_DISAGREE)
    return Graded(verdict="failed" if problems else "passed", summary=". ".join(line.rstrip(". ") for line in summary),
                  problems=problems, gap=Gap(**judgement.model_dump(include=set(Gap.model_fields))), tool_check=check,
                  warnings=warnings, tested=tested)
