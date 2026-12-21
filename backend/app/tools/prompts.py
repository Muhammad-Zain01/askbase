from pathlib import Path

from app.tools.runtime import MAX_CALLS


def load(name: str) -> str:
    return (Path(__file__).parent / name).read_text(encoding="utf-8").strip()


# The base prompt is written in the .md files beside this module.
KNOWLEDGE_INSTRUCTION = load("knowledge_prompt.md")
ANSWER_PROMPT = load("answer_prompt.md").replace("{max_calls}", str(MAX_CALLS))

# One server-owned formatting line per push channel, added to that channel's turn prompt only.
CHANNEL_FORMATTING = {
    "slack": (
        "You are replying in Slack. Keep the reply short, use Slack mrkdwn (*bold*, _italic_, `code`, "
        "bulleted lines) and no headings or tables, and list each cited source as a footnote line "
        "under the reply."
    ),
    "gmail": (
        "You are replying to an email. Write plain text only: no markdown, headings, tables or links in "
        "markup, and keep the reply short. List each cited source as a short numbered list under the reply."
    ),
}
