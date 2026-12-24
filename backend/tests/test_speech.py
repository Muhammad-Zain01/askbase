"""What a phone call reads aloud from a written answer, and what counts as the caller's words."""
import pytest

from app.agent_events.speech import spoken
from app.schemas.channels import VapiConfig
from app.schemas.vapi import VapiRequest


@pytest.mark.parametrize(("written", "cited", "heard"), [
    ("Refunds take 5 days [1]. See [our policy](https://example.com/refunds) [2].\n\n## To start\n- **Email us** [1][3]\n- Quote order #42",
     [1, 2, 3], "Refunds take 5 days. See our policy. To start. Email us. Quote order #42."),
    ("The plan for [2024] is ready [1].", [1], "The plan for [2024] is ready."),
    ("See https://www.example.com/help?x=1. Then call.", [], "See example.com. Then call."),
    ("Go to <https://example.com/a>", [], "Go to example.com."),
    ("Wait <break time=\"9s\"/>here <flush /><<spell>spell>now", [], "Wait here now."),
    ("An unclosed <break stays harmless", [], "An unclosed break stays harmless."),
    ("5 < 10 and 12 > 3", [], "5 < 10 and 12 > 3."),
    ("It costs $30.50, call 555-0100 or write first_name@example.org.", [], "It costs $30.50, call 555-0100 or write first_name@example.org."),
    ("1. Open the app\n2) Choose *Pay*", [], "Open the app. Choose Pay."),
    ("| Size | Price |\n| --- | --- |\n| Small | $5 |", [], "Size, Price. Small, $5."),
    ("```\nrun `this`\n```", [], "run this."),
    ("Is that right?\nGood!", [], "Is that right? Good!"),
    ("営業中です。\n明日も", [], "営業中です。 明日も."),
    ("[1]", [1], ""),
    ("", [], ""),
    ("---\n\n", [], ""),
])
def test_a_written_answer_becomes_plain_speech(written, cited, heard):
    assert spoken(written, cited) == heard


CONFIG = VapiConfig()


def words(*messages, config=CONFIG, **fields):
    said = [{"role": role, "content": text} for role, text in messages]
    return VapiRequest(messages=said, **fields).words(config.notices())


def test_pieces_after_the_last_answer_are_one_question():
    assert words(("system", "Vapi prompt"), ("assistant", "Hello"), ("user", "What are your"),
                 ("user", "opening hours on Sunday?")) == "What are your opening hours on Sunday?"
    assert words(("user", "first"), ("assistant", "An answer."), ("user", "second")) == "second"
    assert words(("user", "first"), ("assistant", "An answer.")) == ""
    assert words() == ""


@pytest.mark.parametrize("notice", [
    "One moment, let me check.", "One moment, let me", "one mom", "One moment, let me check. <flush /> ", "", None,
    CONFIG.paused_message, "Our assistant is un", CONFIG.trouble_message,
    "One moment, let me check. Sorry, I'm having trouble right now.",
])
def test_talking_over_a_notice_keeps_the_first_half(notice):
    assert words(("assistant", "Hi!"), ("user", "How much is a haircut"), ("assistant", notice),
                 ("user", "for children")) == "How much is a haircut for children"


def test_a_real_answer_after_the_waiting_message_ends_the_question():
    assert words(("user", "How much?"), ("assistant", "One moment, let me check. It is thirty dollars."),
                 ("user", "for children")) == "for children"


def test_unusual_messages_never_fail():
    body = VapiRequest(messages=[None, 5, {"role": "tool", "content": "secret"}, {"role": "user"},
                                 {"role": "user", "content": [{"type": "text", "text": "How "}, {"type": "image_url"}, 7,
                                                              {"type": "text", "text": "much?"}]}])
    assert body.words(CONFIG.notices()) == "How much?"
    long = words(("user", "word " * 400 + "what is the price"))
    assert len(long) <= 1000 and long.startswith("word ") and long.endswith("what is the price")
    assert len(words(("user", "x" * 5000))) == 1000


@pytest.mark.parametrize(("call", "thread"), [
    ({"id": "0b7c-1"}, "0b7c-1"), ({"id": "a" * 128}, "a" * 128), ({"id": "a" * 129}, None), ({"id": "a b"}, None),
    ({"id": ""}, None), ({"id": 7}, None), ({}, None), (None, None), ("text", None), ({"id": "a\n"}, None),
])
def test_only_a_plain_call_id_names_a_call(call, thread):
    assert VapiRequest(call=call).thread == thread
