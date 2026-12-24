"""Turn a written answer into text that is fit to be read aloud. The saved answer keeps its markers."""
import re
import unicodedata
from collections.abc import Iterable

ADDRESS = re.compile(r"https?://(?:www\.)?([^\s/<>()\[\]?#:]+)[^\s<>()\[\]]*", re.IGNORECASE)
# Vapi obeys <break>, <spell> and <flush>, so nothing from a document may look like one.
TAG = re.compile(r"</?[a-z!][^<>]*>", re.IGNORECASE)


def host(match: re.Match) -> str:
    ending = re.search(r"[.,;:!?]+$", match[0])
    return match[1].rstrip(".,;:!?") + (ending[0] if ending else "")


def spoken(text: str, cited: Iterable[int] = ()) -> str:
    for number in cited:
        text = re.sub(rf"[ \t]*\[{number}\](?!\()", "", text)
    text = re.sub(r"!?\[([^\[\]]+)\]\([^()\s]*(?:\s+\"[^\"]*\")?\)", r"\1", text)
    text = ADDRESS.sub(host, re.sub(r"<(https?://[^<>\s]+)>", r"\1", text))
    while TAG.search(text):
        text = TAG.sub("", text)
    text = re.sub(r"<(?=[a-z/!])", "", text, flags=re.IGNORECASE)
    sentences = []
    for line in text.splitlines():
        line = re.sub(r"^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+•]\s+|\d{1,2}[.)]\s+)?", "", line)
        if re.fullmatch(r"[\s|:*_=`~-]*", line) or line.startswith("```"):
            continue
        line = re.sub(r"\s*\|\s*", ", ", line.strip().strip("|"))
        line = re.sub(r"\*\*(.+?)\*\*|__(.+?)__", lambda found: found[1] or found[2], line).replace("`", "")
        line = re.sub(r"(?<![\w*])\*(\S(?:.*?\S)?)\*(?![\w*])", r"\1", line)
        line = re.sub(r"(?<!\w)_(\S(?:.*?\S)?)_(?!\w)", r"\1", line)
        if line := " ".join(line.split()):
            ended = unicodedata.category(line[-1]).startswith("P")
            sentences.append(line if ended else line + ".")
    return " ".join(sentences)
