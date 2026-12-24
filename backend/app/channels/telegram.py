"""Telegram's Bot API, read by long polling so AskBase needs no public address. This module only speaks the protocol:
reading updates, turning a private message into an `Inbound`, and sending a reply. Who may ask and which version answers
are decided elsewhere. The bot token is part of every URL, so no URL or provider text is ever raised, logged or stored."""
import asyncio
import re
import time
from collections.abc import Callable
from dataclasses import replace

from app.channels.adapter import Inbound, ReplyRefused
from app.core.errors import ServiceError
from app.tools.outbound import ResponseBudget, outbound

TELEGRAM_API = "https://api.telegram.org"
# Telegram holds an empty request open this long. It must stay under the read timeout of `outbound`.
WAIT_SECONDS = 5
MAX_UPDATES = 10
# Ten of the longest messages, each quoting another and escaped as JSON, still fit. A smaller budget would refuse the
# same batch on every check.
UPDATES_BUDGET = 4 * 1024 * 1024
# Telegram keeps updates for a day. A short stop loses nothing, and yesterday's messages get no surprise answer.
MAX_AGE_SECONDS = 60 * 60
# After a week without updates Telegram restarts their ids at a random number, so an older offset means nothing.
OFFSET_SECONDS = 6 * 24 * 60 * 60
# Telegram allows 4,096 characters, counted as UTF-16 units.
MAX_REPLY_UNITS = 4000

UNREACHABLE = "Telegram could not be reached. Try again."
REFUSED = "Telegram refused the request."
REJECTED_TOKEN = "Telegram rejected the bot token. Copy the current token from @BotFather."
WEBHOOK_SET = "This bot already sends its messages to another service. Disconnect it there, or connect a different bot."
REFUSALS = {
    400: REFUSED,
    401: REJECTED_TOKEN,
    403: REFUSED,
    404: REJECTED_TOKEN,
    409: "Another program is using this bot. Stop it there, or connect a different bot.",
    429: "Telegram is limiting requests. Try again shortly.",
}
# What these say about a reply: this person, or this text, not the bot.
REPLY_REFUSALS = {
    400: "Telegram did not accept this reply.",
    403: "This person can no longer be messaged on Telegram.",
}
# The button that opens a chat with a bot sends this, sometimes with a payload from the link that led there.
START = re.compile(r"/start(?:@\w+)?(?:\s.*)?", re.DOTALL)


def parse(message: object, now: float) -> Inbound | None:
    """A recent text message from a person in a private chat. Groups, media, edits and service messages are None."""
    if not isinstance(message, dict):
        return None
    chat, sender, text = message.get("chat"), message.get("from"), message.get("text")
    number, sent = message.get("message_id"), message.get("date")
    if (not isinstance(chat, dict) or chat.get("type") != "private" or not isinstance(sender, dict)
            or not isinstance(text, str)
            or not all(isinstance(value, int) for value in (chat.get("id"), sender.get("id"), number, sent))
            or now - sent > MAX_AGE_SECONDS):
        return None
    thread, topic, username = str(chat["id"]), message.get("message_thread_id"), sender.get("username")
    if message.get("is_topic_message") is True and isinstance(topic, int):
        thread += f":{topic}"
    return Inbound(external_id=f"{chat['id']}:{number}", thread_key=thread, sender=str(sender["id"]),
                   text="/start" if START.fullmatch(text) else text, bot=sender.get("is_bot") is True,
                   handle="@" + username.lower() if isinstance(username, str) and username else "")


def target(thread_key: str) -> dict:
    chat, _, topic = thread_key.partition(":")
    return {"chat_id": int(chat), **({"message_thread_id": int(topic)} if topic else {})}


def units(text: str) -> int:
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def split(text: str) -> list[str]:
    """The reply in parts Telegram accepts, broken after a paragraph, a line or a word where there is one in the second
    half of a part. Joined, the parts are the text."""
    parts = []
    while units(text) > MAX_REPLY_UNITS:
        # Decoding drops half of a character that the limit cuts in two.
        head = text.encode("utf-16-le", "surrogatepass")[:MAX_REPLY_UNITS * 2].decode("utf-16-le", "ignore")
        cut = next((at + len(mark) for mark in ("\n\n", "\n", " ") if (at := head.rfind(mark)) > len(head) // 2),
                   len(head))
        parts.append(text[:cut])
        text = text[cut:]
    return [part for part in (*parts, text) if part.strip()]


class TelegramAdapter:
    def __init__(self, api_url: str = TELEGRAM_API, clock: Callable[[], float] = time.time):
        # Only tests point this elsewhere.
        self.api_url = api_url
        self.clock = clock

    def test(self, credentials: dict) -> dict[str, str]:
        """The bot behind the token. A bot with a webhook belongs to another service: its webhook is never removed."""
        bot = self.call("getMe", credentials, {})
        webhook = self.call("getWebhookInfo", credentials, {})
        if not isinstance(bot, dict) or not isinstance(bot.get("id"), int) or not isinstance(webhook, dict):
            raise ServiceError(502, UNREACHABLE)
        if webhook.get("url"):
            raise ServiceError(409, WEBHOOK_SET)
        return {"bot_id": str(bot["id"]), "username": str(bot.get("username") or ""),
                "name": str(bot.get("first_name") or "")}

    def fetch(self, credentials: dict, cursor: dict | None) -> tuple[list[Inbound], dict]:
        """`cursor` is the next update id, or None before the first one, and when an update last arrived. Asking for an
        offset confirms everything before it, so nothing is read twice while the cursor is kept."""
        now = self.clock()
        if cursor is None:
            # A negative offset reads the newest update and forgets the older ones.
            newest = self.updates(credentials, {"offset": -1, "limit": 1, "timeout": 0})
            return [], {"offset": newest[-1]["update_id"] + 1 if newest else None, "read_at": int(now)}
        payload = {"limit": MAX_UPDATES, "timeout": WAIT_SECONDS, "allowed_updates": ["message"]}
        if cursor["offset"] is not None and now - cursor["read_at"] < OFFSET_SECONDS:
            payload["offset"] = cursor["offset"]
        messages = []
        for update in self.updates(credentials, payload):
            cursor = {"offset": update["update_id"] + 1, "read_at": int(now)}
            if message := parse(update.get("message"), now):
                messages.append(replace(message, cursor=cursor))
        return messages, cursor

    def updates(self, credentials: dict, payload: dict) -> list[dict]:
        found = self.call("getUpdates", credentials, payload, ResponseBudget(UPDATES_BUDGET))
        if not isinstance(found, list) or not all(
                isinstance(item, dict) and isinstance(item.get("update_id"), int) for item in found):
            raise ServiceError(502, UNREACHABLE)
        return found

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> None:
        """Sends each part once, in order. A part that fails ends the reply: what was sent is never sent again."""
        for part in split(text):
            self.call("sendMessage", credentials, {**target(thread_key), "text": part,
                                                   "link_preview_options": {"is_disabled": True}})

    def typing(self, credentials: dict, thread_key: str) -> None:
        self.call("sendChatAction", credentials, {**target(thread_key), "action": "typing"})

    def call(self, method: str, credentials: dict, payload: dict, budget: ResponseBudget | None = None):
        """One Bot API call and its `result`. A refusal becomes application text, chosen by its HTTP status."""
        try:
            response = asyncio.run(self.post(method, credentials.get("bot_token", ""), payload, budget))
        except ServiceError:
            raise ServiceError(502, UNREACHABLE) from None
        status = response.status_code
        if method == "sendMessage" and status in REPLY_REFUSALS:
            raise ReplyRefused(502, REPLY_REFUSALS[status])
        if status in REFUSALS:
            raise ServiceError(502, REFUSALS[status])
        try:
            data = response.json() if status == 200 else None
        except ValueError:
            data = None
        if not isinstance(data, dict) or data.get("ok") is not True:
            raise ServiceError(502, UNREACHABLE)
        return data.get("result")

    async def post(self, method: str, token: str, payload: dict, budget: ResponseBudget | None):
        url = f"{self.api_url}/bot{token}/{method}"
        async with outbound(url, None, lambda: None, budget=budget) as client, client:
            return await client.post(url, json=payload)
