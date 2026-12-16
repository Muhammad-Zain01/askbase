"""Turn text into sparse keyword vectors. Qdrant multiplies them by how rare each term is in the collection (IDF)."""
import re
import unicodedata
from collections import Counter
from hashlib import blake2b

# BM25 term saturation and length normalization, with the length of a typical passage in terms.
K1, B, TYPICAL_TERMS = 1.2, 0.75, 150
TERM = re.compile(r"\w+(?:[-./]\w+)*")
# Question words and glue that would otherwise rank passages on a match that means nothing.
STOPWORDS = frozenset(
    "a an and are as at be by can do does for from how i in is it its of on or that the this to was we what when "
    "where which who why will with you your".split()
)


def terms(text: str) -> list[str]:
    """Lowercase words. A joined code such as AB-1204 is kept whole and also split into its parts."""
    found = []
    for term in TERM.findall(unicodedata.normalize("NFKC", text).casefold()):
        parts = re.split(r"[-./]", term)
        found.extend([term, *parts] if len(parts) > 1 else parts)
    return [term for term in found if term not in STOPWORDS]


def term_index(term: str) -> int:
    """A stable 32-bit id. Python's own hash changes with every process."""
    return int.from_bytes(blake2b(term.encode(), digest_size=4).digest(), "big")


def encode_passage(text: str) -> dict[int, float]:
    found = terms(text)
    length = K1 * (1 - B + B * len(found) / TYPICAL_TERMS)
    weights: dict[int, float] = {}
    for term, count in Counter(found).items():
        index = term_index(term)
        weights[index] = weights.get(index, 0) + count * (K1 + 1) / (count + length)
    return weights


def encode_query(text: str) -> dict[int, float]:
    return {term_index(term): 1.0 for term in terms(text)}
