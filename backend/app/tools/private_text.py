"""Whether words on their way to an outside service came from private text rather than from the user.

This compares wording. It stops names, numbers, addresses and phrases copied from the organization's own documents and
records. It cannot recognise the same fact told in other words."""

import re
import unicodedata

from app.tools.stated import stated

WORD = re.compile(r"[^\W_]+")
SEPARATORS = re.compile(r"[\s/?&=,;|\"'()<>\[\]{}]+")
STARTS = ".!?:\n•*#>-"


def words(text: str) -> list[str]:
    return WORD.findall(unicodedata.normalize("NFC", text))


def grams(items: list[str], size: int):
    return zip(*(items[i:] for i in range(size)), strict=False)


def names(texts: list[str]) -> set[str]:
    """Words the private text writes with a capital inside a sentence, and never without one."""
    capital, small = set(), set()
    for text in map(lambda text: unicodedata.normalize("NFC", text), texts):
        for match in WORD.finditer(text):
            word = match[0]
            if word == word.lower():
                small.add(word.casefold())
            elif len(word) >= (4 if word.isupper() else 3):
                before = text[:match.start()].rstrip(" \t")
                if before and before[-1] not in STARTS:
                    capital.add(word.casefold())
    return capital - small


def copied(values: list[str], private: list[str], public: list[str], *, topic: bool = False) -> str | None:
    """The first words of `values` that only the private text supplied, or None. `topic` is for a short description of
    a kind of data, such as "google maps reviews", where a well-known name or a common pair of words gives nothing away."""
    if not private:
        return None
    known = {word.casefold() for text in public for word in words(text)}
    held = [[word.casefold() for word in words(text)] for text in private]
    sizes = (4,) if topic else (2, 3)
    phrases = {gram for text in held for size in sizes for gram in grams(text, size)}
    proper = set() if topic else names(private)
    for value in values:
        for token in SEPARATORS.split(value):
            token = token.strip(".:-!#")
            marked = "@" in token or "." in token or any(c.isdigit() for c in token)
            if marked and len(token) >= 5 and any(stated(token, text) for text in private) \
                    and not any(stated(token, text) for text in public):
                return token
        found = words(value)
        lower = [word.casefold() for word in found]
        for word in lower:
            if word in known:
                continue
            if word in proper:
                return word
            # Scripts without capitals or spaces: a run of letters is compared as it stands.
            if len(word) >= (8 if topic else 4) and word.lower() == word.upper() and not word.isdigit() \
                    and any(word in text.casefold() for text in private) \
                    and not any(word in text.casefold() for text in public):
                return word
        for size in sizes:
            for gram in grams(lower, size):
                if gram in phrases and any(word not in known for word in gram) \
                        and (size > 2 or all(len(word) >= 4 for word in gram)):
                    return " ".join(gram)
    return None
