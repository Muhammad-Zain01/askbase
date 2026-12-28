import pytest

from app.services.evaluation_cause import likely_cause


@pytest.mark.parametrize("name, searched, given, states, differs, cause", [
    ("no search", False, set(), {1}, {2}, "answer"),
    ("two passages disagree", True, {1, 2}, {1}, {2}, "conflict"),
    ("a new passage disagrees with a given one", True, {1}, {2}, {1}, "conflict"),
    ("it was given the answer", True, {1}, {1}, set(), "answer"),
    ("one passage holds both", True, {1}, {1}, {1}, "answer"),
    ("only a new passage has it", True, {1}, {2}, set(), "search"),
    ("nothing was given", True, set(), {1}, set(), "search"),
    ("the documents say something else", True, {1}, set(), {1}, "wrong"),
    ("nothing mentions it", True, {1}, set(), set(), "missing"),
])
def test_the_first_matching_row_decides(name, searched, given, states, differs, cause):
    assert likely_cause(searched=searched, given=given, states=states, differs=differs) == cause
