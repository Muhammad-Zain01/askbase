"""Whether the user wrote a value. A tool sends nothing the model made up, found in history or read in a result."""

import unicodedata

# Scripts written without spaces between words, where a neighbouring letter says nothing about where a word ends.
UNSPACED = ("CJK", "HIRAGANA", "KATAKANA", "HANGUL", "THAI", "LAO", "KHMER", "MYANMAR", "TIBETAN")


def flanks(neighbour, edge):
    """Whether `neighbour` continues the word or number that `edge` belongs to."""
    if unicodedata.category(neighbour)[0] not in "LNM":
        return False
    return not any(unicodedata.name(c, "").startswith(UNSPACED) for c in (neighbour, edge))


def joined(text, at, step):
    """Whether the text runs on past position `at`: another letter or digit, directly or over `-`, `.`, `,` and alike."""
    near = at + step
    if not 0 <= near < len(text):
        return False
    if flanks(text[near], text[at]):
        return True
    return text[near] in "-_.,@/" and 0 <= near + step < len(text) and flanks(text[near + step], text[at])


def stated(value, question):
    """Whether the user wrote `value` as a whole, not as part of a longer word or number."""
    text = unicodedata.normalize("NFC", question).casefold()
    number = isinstance(value, (int, float))
    forms = {str(value), str(int(value))} if isinstance(value, float) and value.is_integer() else {str(value)}
    for form in forms:
        needle = unicodedata.normalize("NFC", form).casefold()
        start = text.find(needle) if needle else -1
        while start >= 0:
            end = start + len(needle) - 1
            # A minus before a number is its sign, so the unsigned number was not what the user wrote.
            signed = number and start > 0 and text[start - 1] == "-" and not needle.startswith("-")
            if not signed and not joined(text, start, -1) and not joined(text, end, 1):
                return True
            start = text.find(needle, start + 1)
    return False
