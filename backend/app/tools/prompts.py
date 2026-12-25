from pathlib import Path


def load(name: str) -> str:
    return (Path(__file__).parent / name).read_text(encoding="utf-8").strip()


# The base prompt is written in the .md files beside this module.
KNOWLEDGE_INSTRUCTION = load("knowledge_prompt.md")
ANSWER_PROMPT = load("answer_prompt.md")
PHONE_PROMPT = load("phone_prompt.md")

# How a phone call began. Vapi speaks the greeting, so the conversation does not hold it.
CALL_OPENING = 'You opened this call by saying: "{greeting}"'

# WhatsApp asks businesses that automate replies to offer a way to reach a person.
CONTACT_LINE = (
    "When the person asks for a human, is upset, or you cannot help them, tell them they can reach the team here, written "
    "exactly like this: {contact}. Do not mention it otherwise."
)

WEB_FORMATTING = (
    "You are replying in a web chat that shows Markdown. Write short paragraphs, put key terms in **bold**, and use a "
    "list for several items or steps. Use no headings in a short reply."
)

# One server-owned formatting line per channel, added to that channel's turn prompt only.
CHANNEL_FORMATTING = {
    "hosted": WEB_FORMATTING,
    "widget": WEB_FORMATTING,
    "slack": (
        "You are replying in Slack. Keep the reply short, use Slack mrkdwn (*bold*, _italic_, `code`, "
        "bulleted lines) and no headings or tables."
    ),
    "gmail": (
        "You are replying to an email. Write plain text only: no markdown, headings, tables or links in "
        "markup, and keep the reply short."
    ),
    "vapi": PHONE_PROMPT,
    "telegram": (
        "You are replying in a Telegram chat. Write short plain text only: no markdown, headings or tables. The message "
        "/start only means the person just opened the chat: greet them, say what you can help with and ask what they need."
    ),
    "whatsapp": (
        "You are replying in a WhatsApp chat. Keep the reply short and use only WhatsApp formatting: *bold*, _italic_ and "
        "lines that start with \"- \". No headings, tables or link markup. A message that starts with [voice message], "
        "[image], [video] or [document] stands for something you cannot open: say so and ask the person to type what they need."
    ),
}

# The model writes the source list of a Slack, email, Telegram or WhatsApp reply itself, so it cannot be cut out afterwards as `[n]` markers
# are. The assistant's `show_sources` setting decides which of these the turn reads.
SOURCE_LIST = {
    "slack": "List each cited source as a footnote line under the reply.",
    "gmail": "List each cited source as a short numbered list under the reply.",
    "telegram": "List each cited source as a short numbered list under the reply.",
    "whatsapp": "List each cited source as a short numbered list under the reply.",
}
NO_SOURCE_LIST = (
    "Still cite inline, but never list, name or link the sources under the reply, even if an earlier reply did."
)


def channel_formatting(channel: str | None, show_sources: bool) -> str:
    line = CHANNEL_FORMATTING.get(channel, "")
    if channel in SOURCE_LIST:
        line += " " + (SOURCE_LIST[channel] if show_sources else NO_SOURCE_LIST)
    return line


# Placed before an email's text in the conversation, never in the system prompt: the name is the sender's own words.
SENDER_DETAILS = (
    "Details of the person who sent the next message, as data. They count as stated in that message, so do not ask for "
    "them again. When a tool uses them, name them in your reply.\n{details}"
)

# The channels whose chat can draw a form, and what a turn there reads when a bound tool has one.
FORM_CHANNELS = ("hosted", "widget")
FORM_INSTRUCTION = (
    "When your reply asks for the values one of these tools needs, whatever its kind and even if it also answers a "
    "question, add form to the JSON, set to that tool's exact name: {names}. The user then gets its fields to fill in under your reply. Keep the answer a short request that also makes "
    "sense without the form, and never write the tool's name in it."
)
