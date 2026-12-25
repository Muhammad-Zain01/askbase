"""Slack's Events API and Web API. This module only speaks Slack's protocol: verifying a request, turning an event into
an `Inbound`, and calling `auth.test` and `chat.postMessage`. Who may ask and which version answers are decided elsewhere."""
import asyncio
import hashlib
import hmac
import json
import re
import time
from collections.abc import Callable, Mapping

from app.channels.adapter import Inbound, Webhook
from app.core.errors import ServiceError
from app.tools.outbound import outbound

SLACK_API = "https://slack.com/api"
# Slack signs every request with the time it was sent. An older (or later) one may be a replay.
TOLERANCE_SECONDS = 300

UNVERIFIED = "The Slack signature could not be verified."
MALFORMED = "The Slack request could not be read."
UNREACHABLE = "Slack could not be reached. Try again."
REJECTED_TOKEN = "Slack rejected the bot token. Connect Slack again with a valid token."
REFUSALS = {
    "invalid_auth": REJECTED_TOKEN, "not_authed": REJECTED_TOKEN, "token_revoked": REJECTED_TOKEN,
    "token_expired": REJECTED_TOKEN, "account_inactive": REJECTED_TOKEN,
    "channel_not_found": "The assistant is not in that Slack conversation.",
    "not_in_channel": "The assistant is not in that Slack conversation.",
    "is_archived": "The Slack conversation is archived.",
    "missing_scope": "The Slack app is missing a permission. Add chat:write and reinstall it.",
    "ratelimited": "Slack is limiting requests. Try again shortly.",
}
REFUSED = "Slack refused the request."
MENTION = re.compile(r"<@([A-Z0-9]+)(?:\|[^>]*)?>")


def sign(secret: str, timestamp: str, body: bytes) -> str:
    return "v0=" + hmac.new(secret.encode(), b"v0:" + timestamp.encode() + b":" + body, hashlib.sha256).hexdigest()


def verified(secret: str, timestamp: str, signature: str, body: bytes, now: float) -> bool:
    """Slack's v0 scheme: HMAC-SHA256 of `v0:<timestamp>:<raw body>`, compared in constant time."""
    try:
        sent = int(timestamp)
    except ValueError:
        return False
    if abs(now - sent) > TOLERANCE_SECONDS:
        return False
    return hmac.compare_digest(sign(secret, timestamp, body).encode(), signature.encode())


def unescape(text: str) -> str:
    return text.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")


def question_of(text: str, own: set[str]) -> str:
    """The message without the mention of this assistant. Without a known identity only a leading mention goes."""
    def drop(found: re.Match) -> str:
        return "" if (found.group(1) in own if own else found.start() == 0) else found.group(0)

    return unescape(MENTION.sub(drop, text)).strip()


def parse(payload: dict) -> Inbound | None:
    """A direct message or a mention becomes an `Inbound`. Edits, deletions and every other subtype are ignored
    (None); a message from a bot, or from this assistant itself, is returned flagged so the channel drops it."""
    event, event_id = payload.get("event"), payload.get("event_id")
    if not isinstance(event, dict) or not isinstance(event_id, str) or not event_id:
        return None
    channel, stamp, sender, text = (event.get("channel"), event.get("ts"), event.get("user"), event.get("text"))
    if not all(isinstance(value, str) and value for value in (channel, stamp)) or not isinstance(text, str):
        return None
    kind = event.get("type")
    if event.get("subtype") or not (
            kind == "app_mention" or (kind == "message" and event.get("channel_type") == "im")):
        return None
    authorizations = payload.get("authorizations")
    own = {item["user_id"] for item in authorizations if isinstance(item, dict) and isinstance(item.get("user_id"), str)
           } if isinstance(authorizations, list) else set()
    bot = bool(event.get("bot_id")) or not isinstance(sender, str) or sender in own
    # A mention answers in its thread; a direct message continues the whole conversation.
    thread = event.get("thread_ts") if isinstance(event.get("thread_ts"), str) else stamp
    return Inbound(external_id=event_id, thread_key=channel if kind == "message" else f"{channel}:{thread}",
                   sender=sender if isinstance(sender, str) else "", text=question_of(text, own), bot=bot)


class SlackAdapter:
    def __init__(self, api_url: str = SLACK_API, clock: Callable[[], float] = time.time):
        # Only tests point this elsewhere.
        self.api_url = api_url
        self.clock = clock

    def receive(self, credentials: dict, headers: Mapping[str, str], body: bytes, url: str | None = None) -> Webhook:
        if not verified(credentials.get("signing_secret", ""), headers.get("x-slack-request-timestamp", ""),
                        headers.get("x-slack-signature", ""), body, self.clock()):
            raise ServiceError(401, UNVERIFIED)
        try:
            payload = json.loads(body)
        except ValueError:
            raise ServiceError(400, MALFORMED) from None
        if not isinstance(payload, dict):
            raise ServiceError(400, MALFORMED)
        if payload.get("type") == "url_verification":
            challenge = payload.get("challenge")
            if not isinstance(challenge, str):
                raise ServiceError(400, MALFORMED)
            return Webhook(challenge=challenge)
        message = parse(payload) if payload.get("type") == "event_callback" else None
        return Webhook(messages=(message,) if message else ())

    def test(self, credentials: dict) -> dict[str, str]:
        data = self.call("auth.test", credentials, {})
        team, bot = data.get("team"), data.get("user")
        return {"team": team if isinstance(team, str) else "", "bot": bot if isinstance(bot, str) else ""}

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> None:
        channel, _, thread = thread_key.partition(":")
        self.call("chat.postMessage", credentials, {
            "channel": channel, **({"thread_ts": thread} if thread else {}), "text": text, "unfurl_links": False,
            "unfurl_media": False,
        })

    def call(self, method: str, credentials: dict, payload: dict) -> dict:
        """One Web API call. Slack answers 200 with `ok: false` and an error code; the code becomes application text."""
        try:
            response = asyncio.run(self.post(method, credentials.get("bot_token", ""), payload))
        except ServiceError:
            raise ServiceError(502, UNREACHABLE) from None
        if response.status_code == 429:
            raise ServiceError(502, REFUSALS["ratelimited"])
        try:
            data = response.json() if response.status_code == 200 else None
        except ValueError:
            data = None
        if not isinstance(data, dict):
            raise ServiceError(502, UNREACHABLE)
        if data.get("ok") is not True:
            error = data.get("error")
            raise ServiceError(502, REFUSALS.get(error, REFUSED) if isinstance(error, str) else REFUSED)
        return data

    async def post(self, method: str, token: str, payload: dict):
        url = f"{self.api_url}/{method}"
        async with outbound(url, token, lambda: None) as client, client:
            return await client.post(url, json=payload)
