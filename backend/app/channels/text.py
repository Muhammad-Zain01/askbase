"""Splitting a reply into the parts a chat service accepts."""


def units(text: str) -> int:
    """How Telegram and WhatsApp count: an emoji is two."""
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def split(text: str, limit: int) -> list[str]:
    """The reply in parts of at most `limit` UTF-16 units, broken after a paragraph, a line or a word where there is one
    in the second half of a part. Joined, the parts are the text."""
    parts = []
    while units(text) > limit:
        # Decoding drops half of a character that the limit cuts in two.
        head = text.encode("utf-16-le", "surrogatepass")[:limit * 2].decode("utf-16-le", "ignore")
        cut = next((at + len(mark) for mark in ("\n\n", "\n", " ") if (at := head.rfind(mark)) > len(head) // 2),
                   len(head))
        parts.append(text[:cut])
        text = text[cut:]
    return [part for part in (*parts, text) if part.strip()]
